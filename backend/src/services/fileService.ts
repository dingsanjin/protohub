import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import bcrypt from 'bcryptjs';
import unzipper from 'unzipper';
import AdmZip from 'adm-zip';
import { createFile, findFileById, findFileByShortId, updateFile, deleteFile as deleteFileRepo, getUserFiles, incrementVisitCount } from '../repositories/fileRepository';
import { createFileFolder, deleteFileFolder, findFolderById } from '../repositories/folderRepository';
import { createVersion, getVersionsByFileId, getVersionById, getNextVersionNumber, deleteVersion, updateVersionNote } from '../repositories/versionRepository';
import { generateShortId, getFileExtension, getFileType } from '../utils/helpers';
import type { FileData, FileListParams } from '../types';

const STORAGE_PATH = process.env.FILE_STORAGE_PATH || './uploads';

// 解压时跳过的目录（只过滤明显的噪声，其余都解开）
const EXTRACT_SKIP_DIRS = new Set([
  '__MACOSX', '.DS_Store',
  'node_modules', '.git', '.svn', '.hg',
]);

// Axure 9+ 的 .rp 是私有二进制格式，纯 Linux 后端无法解析。
// 拦在入口，提示用户在 Axure 中导出 HTML 后再上传 zip。
// 短链 ID 查重：DB 唯一索引保证撞号会报 500，这里生成时直接避开。
// 同时查磁盘目录（版本目录 v{id} 与文件目录 {id} 都查），防止版本解压目录被撞号覆盖。
// 43 亿组合在万级文件时碰撞率约 1%，循环重试即可覆盖；连续 5 次撞上则加长一位兜底。
async function uniqueShortId(userId: number): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const id = generateShortId();
    const inDb = await findFileByShortId(id);
    const onDisk = fs.existsSync(path.join(STORAGE_PATH, String(userId), id)) ||
      fs.existsSync(path.join(STORAGE_PATH, String(userId), `v${id}`));
    if (!inDb && !onDisk) return id;
  }
  return generateShortId() + generateShortId().slice(0, 1);
}

// 公共：保存上传文件到磁盘。zip 自动解压。
// 返回 { type, storagePath, extractDir }
async function saveUploadedFile(
  file: Express.Multer.File,
  userId: number,
  shortIdHint: string,
  originalName: string
): Promise<{ type: string; storagePath: string; extractDir: string | null }> {
  const extension = getFileExtension(originalName);
  let type = getFileType(extension);

  // .rp / .rplib：私有二进制，服务端无法解析，提示导出 HTML
  if (type === 'axure') {
    throw new Error('AXURE_RP_FORMAT_UNSUPPORTED: 请在 Axure 中导出 HTML 后上传 zip');
  }

  const userDir = path.join(STORAGE_PATH, String(userId));
  if (!fs.existsSync(userDir)) fs.mkdirSync(userDir, { recursive: true });

  let storagePath = `${userId}/${shortIdHint}${extension}`;
  const fullPath = path.join(STORAGE_PATH, storagePath);
  let extractDir: string | null = null;

  if (type === 'zip') {
    extractDir = path.join(STORAGE_PATH, String(userId), shortIdHint);
    const entryPoint = await extractZip(file.buffer, extractDir);
    if (entryPoint) {
      storagePath = path.relative(STORAGE_PATH, entryPoint);
      type = 'html';
    } else {
      fs.writeFileSync(fullPath, file.buffer);
    }
  } else {
    fs.writeFileSync(fullPath, file.buffer);
  }
  return { type, storagePath, extractDir };
}

// 上传内容里的开发垃圾：任意层级都剥掉，否则 zip 里嵌套的 .git/.claude 会随每个版本
// 全量落盘，几十个版本就能把磁盘吃满（历史事故：49 个版本攒出 3.3G）
const JUNK_DIR_NAMES = new Set([
  '.git', '.github', '.gitlab', '.svn', '.hg', '.claude', '.trae',
  '.idea', '.vscode', 'node_modules', '__MACOSX', '.cache', '.parcel-cache',
]);
const JUNK_FILE_NAMES = new Set(['.DS_Store']);

async function stripJunk(dir: string): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (JUNK_DIR_NAMES.has(e.name)) {
        fs.rmSync(p, { recursive: true, force: true });
      } else {
        await stripJunk(p);
      }
    } else if (JUNK_FILE_NAMES.has(e.name)) {
      fs.rmSync(p, { force: true });
    }
  }
}

async function extractZip(buffer: Buffer, targetDir: string): Promise<string | null> {
  // 损坏/非法 zip 必须抛错给用户明确反馈；此前失败被吞成 null，
  // 坏包会当普通文件存下来且无任何提示（2026-09-23 回归测试发现）
  let zipDir: import('unzipper').CentralDirectory;
  try {
    zipDir = await unzipper.Open.buffer(buffer);
  } catch {
    throw new Error('ZIP_FILE_CORRUPT: zip 文件损坏或不是有效的压缩包，请重新打包后上传');
  }

  try {
    await fs.promises.mkdir(targetDir, { recursive: true });
    await zipDir.extract({ path: targetDir });
  } catch {
    fs.rmSync(targetDir, { recursive: true, force: true });
    throw new Error('ZIP_FILE_CORRUPT: zip 解压中断，文件可能不完整，请重新打包后上传');
  }

  try {

    await stripJunk(targetDir);

    const entries = await fs.promises.readdir(targetDir);

    let entryPoint = null;

    const findEntryPoint = async (dir: string): Promise<string | null> => {
      const files = await fs.promises.readdir(dir, { withFileTypes: true });

      // 先在当前层找 index.html（短路：浅层优先）
      for (const file of files) {
        if (file.isFile() && (file.name === 'index.html' || file.name === 'index.htm')) {
          return path.join(dir, file.name);
        }
      }
      // 再递归子目录（跳过干扰目录）
      for (const file of files) {
        if (file.isDirectory()) {
          if (EXTRACT_SKIP_DIRS.has(file.name)) continue;
          if (file.name.startsWith('.') && file.name !== '.well-known') continue;
          const found = await findEntryPoint(path.join(dir, file.name));
          if (found) return found;
        }
      }
      // 最后兜底：当前层第一个 .html
      for (const file of files) {
        if (file.isFile() && (file.name.endsWith('.html') || file.name.endsWith('.htm'))) {
          return path.join(dir, file.name);
        }
      }

      return null;
    };

    entryPoint = await findEntryPoint(targetDir);

    return entryPoint;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('ZIP_FILE_CORRUPT')) throw e;
    return null;
  }
}

// 在解压目录里找 Vite 项目根（含 package.json + vite.config）
// 最多往下找 3 层，避免误把 node_modules 当根
function findViteProjectRoot(extractDir: string, depth = 0): string | null {
  if (depth > 3) return null;
  const pkgPath = path.join(extractDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const hasViteConfig = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'vite.config.cjs']
      .some(f => fs.existsSync(path.join(extractDir, f)));
    if (hasViteConfig) return extractDir;
    // 检查 package.json 里的 devDependencies / dependencies
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const all = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (all.vite) return extractDir;
    } catch {}
  }
  // 递归子目录
  try {
    const entries = fs.readdirSync(extractDir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== '__MACOSX') {
        const found = findViteProjectRoot(path.join(extractDir, e.name), depth + 1);
        if (found) return found;
      }
    }
  } catch {}
  return null;
}

// 异步跑 npm install + npm run build，输出写到 log 文件
function runBuild(projectDir: string, logFile: string, timeoutMs: number): Promise<{ ok: boolean; code: number | null; signal: string | null }> {
  return new Promise((resolve) => {
    const logStream = fs.createWriteStream(logFile, { flags: 'a' });
    const child = spawn('bash', ['-c', 'npm install --no-audit --no-fund --loglevel=error && (npm run build 2>&1 || npx vite build --logLevel warn 2>&1)'], {
      cwd: projectDir,
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=768', CI: '1' },
    });
    child.stdout.pipe(logStream);
    child.stderr.pipe(logStream);
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch {}
      logStream.write('\n\n[protohub-build] TIMEOUT after ' + timeoutMs + 'ms\n');
      resolve({ ok: false, code: null, signal: 'SIGTERM' });
    }, timeoutMs);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      logStream.end();
      resolve({ ok: code === 0, code, signal });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      logStream.write('\n\n[protohub-build] SPAWN ERROR: ' + err.message + '\n');
      logStream.end();
      resolve({ ok: false, code: null, signal: null });
    });
  });
}

// 在 build 后的 dist/ 里找 index.html
function findDistEntry(projectDir: string): string | null {
  const distDir = path.join(projectDir, 'dist');
  if (!fs.existsSync(distDir)) return null;
  const candidates = ['index.html', 'index.htm'];
  for (const c of candidates) {
    const p = path.join(distDir, c);
    if (fs.existsSync(p)) return p;
  }
  // 找第一个 .html
  try {
    const files = fs.readdirSync(distDir, { withFileTypes: true });
    for (const f of files) {
      if (f.isFile() && f.name.toLowerCase().endsWith('.html')) {
        return path.join(distDir, f.name);
      }
    }
  } catch {}
  return null;
}

export async function uploadFile(
  file: Express.Multer.File,
  userId: number,
  folderId?: number,
  customName?: string,
  shareMode: 'private' | 'public' | 'password' = 'private',
  sharePassword?: string,
  expireAt?: string | null,
  downloadEnabled?: boolean
): Promise<FileData> {
  const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const displayName = customName?.trim() || originalName;
  const shortId = await uniqueShortId(userId);
  // 抽公共逻辑：保存到磁盘（解压+写文件）
  const saved = await saveUploadedFile(file, userId, shortId, originalName);
  let { type, storagePath, extractDir } = saved;

  const createdFile = await createFile({
    user_id: userId,
    name: displayName,
    original_name: originalName,
    type: type as any,
    size: file.size,
    storage_path: storagePath,
    short_id: shortId,
    share_mode: shareMode,
    share_password: shareMode === 'password' && sharePassword ? await bcrypt.hash(sharePassword, 10) : null,
    expire_at: expireAt || null,
    download_enabled: downloadEnabled ? 1 : 0,
    visit_count: 0,
    last_visited_at: null,
  });

  if (folderId) {
    const folder = await findFolderById(folderId);
    if (folder && folder.user_id === userId) {
      await createFileFolder(createdFile.id, folderId);
    }
  }

  // 解压型 + Vite 项目：异步触发 build
  // 立即返回（type=html, storage_path=源码入口），后台跑 build，成功后更新 storage_path → dist 入口
  if (extractDir && type === 'html' && fs.existsSync(extractDir)) {
    const projectRoot = findViteProjectRoot(extractDir);
    if (projectRoot) {
      const logFile = path.join(extractDir, '.protohub-build.log');
      const createdFileId = createdFile.id;
      setImmediate(() => {
        runBuild(projectRoot, logFile, 5 * 60 * 1000).then(async (res) => {
          if (res.ok) {
            const distEntry = findDistEntry(projectRoot);
            if (distEntry) {
              const newStoragePath = path.relative(STORAGE_PATH, distEntry);
              await updateFile(createdFileId, { storage_path: newStoragePath, size: fs.statSync(distEntry).size });
            }
          }
        }).catch(() => {});
      });
    }
  }

  // 创建初始版本记录 v1
  await createVersion({
    file_id: createdFile.id,
    version_number: 1,
    storage_path: storagePath,
    original_name: originalName,
    size: file.size,
    type: type as any,
    note: '初始版本',
    created_by: userId,
  });

  return createdFile;
}

export async function getFile(fileId: number, userId: number): Promise<FileData | undefined> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return undefined;
  }
  return file;
}

export async function listFiles(userId: number, params: FileListParams): Promise<{ list: FileData[]; total: number }> {
  return getUserFiles(userId, params);
}

export async function removeFile(fileId: number, userId: number): Promise<boolean> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return false;
  }

  const fullPath = path.join(STORAGE_PATH, file.storage_path);
  // 解压型上传的 storage_path 指向入口文件（如 1/shortId/sub/index.html），
  // 这里必须删整个解压根目录 1/shortId/，否则会残留其它子文件（css/js 等）。
  const extractDir = path.join(STORAGE_PATH, String(file.user_id), file.short_id);
  if (fs.existsSync(extractDir)) {
    fs.rmSync(extractDir, { recursive: true, force: true });
  } else if (fs.existsSync(fullPath)) {
    if (fs.statSync(fullPath).isDirectory()) {
      fs.rmSync(fullPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(fullPath);
    }
  }

  // 历史版本落盘在 v{shortId} 目录（与主 short_id 无关），必须一并删除，
  // 否则删文件后这些目录成为永久孤儿（历史事故：63 个孤儿目录攒出 3.2G）
  const versions = await getVersionsByFileId(fileId);
  for (const v of versions) {
    const dirName = (v.storage_path || '').split('/')[1];
    if (!dirName || dirName === file.short_id) continue;
    const versionDir = path.join(STORAGE_PATH, String(file.user_id), dirName);
    if (fs.existsSync(versionDir)) {
      fs.rmSync(versionDir, { recursive: true, force: true });
    }
  }

  await deleteFileFolder(fileId);
  await deleteFileRepo(fileId);

  return true;
}

export async function updateFileInfo(fileId: number, userId: number, updates: Partial<Pick<FileData, 'name'>> & { folder_id?: number | null }): Promise<FileData | undefined> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return undefined;
  }

  const { folder_id, ...fileUpdates } = updates;

  if (folder_id !== undefined) {
    await deleteFileFolder(fileId);
    if (folder_id !== null && folder_id !== undefined) {
      const folder = await findFolderById(folder_id);
      if (folder && folder.user_id === userId) {
        await createFileFolder(fileId, folder_id);
      }
    }
  }

  if (Object.keys(fileUpdates).length > 0) {
    return updateFile(fileId, fileUpdates);
  }

  return findFileById(fileId);
}

export async function moveFileToFolder(fileId: number, userId: number, folderId: number | null): Promise<boolean> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return false;
  }

  await deleteFileFolder(fileId);

  if (folderId !== null && folderId !== undefined) {
    const folder = await findFolderById(folderId);
    if (!folder || folder.user_id !== userId) {
      return false;
    }
    await createFileFolder(fileId, folderId);
  }

  await updateFile(fileId, {});

  return true;
}

export async function setShareSettings(fileId: number, userId: number, settings: { share_mode: FileData['share_mode']; password?: string; expire_at?: string; download_enabled?: boolean }): Promise<FileData | undefined> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return undefined;
  }

  const updates: Partial<FileData> = {
    share_mode: settings.share_mode,
    expire_at: settings.expire_at || null,
  };

  if (settings.download_enabled !== undefined) {
    updates.download_enabled = settings.download_enabled ? 1 : 0;
  }

  if (settings.share_mode === 'password') {
    updates.share_password = settings.password ? await bcrypt.hash(settings.password, 10) : null;
  } else {
    updates.share_password = null;
  }

  return updateFile(fileId, updates);
}

// 下载打包：把原型当前内容打成 zip。
// 目录型（storage_path 指向解压目录里的入口文件）→ 从解压根打整棵树，保留上传时的文件夹结构；
// 单文件 → zip 里只有这个文件本身。
export function buildFileDownload(file: FileData): { buffer: Buffer; filename: string } {
  const sp = file.storage_path;
  const isDirType = sp.split('/').length > 2;
  const zip = new AdmZip();

  if (isDirType) {
    // 解压根 = 前两段（用户目录/解压目录），如 "1/vXxX"。
    // 不能用 dirname(storage_path)：入口 html 可能嵌在上传文件夹深处（1/sXx/我的原型/index.html），
    // 用 dirname 会把最外层文件夹丢掉，破坏"保持上传时结构"的语义
    const extractRoot = path.join(STORAGE_PATH, ...sp.split('/').slice(0, 2));
    zip.addLocalFolder(extractRoot);
  } else {
    zip.addLocalFile(path.join(STORAGE_PATH, sp));
  }

  const base = (file.name || file.original_name || 'prototype')
    .replace(/\.(zip|html|htm)$/i, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim() || 'prototype';
  return { buffer: zip.toBuffer(), filename: `${base}.zip` };
}

export async function verifySharePassword(shortId: string, password: string): Promise<FileData | null> {
  const file = await findFileByShortId(shortId);
  if (!file) {
    return null;
  }

  if (file.share_mode !== 'password' || !file.share_password) {
    return null;
  }

  const isValid = await bcrypt.compare(password, file.share_password);
  return isValid ? file : null;
}

export async function getPreviewFile(shortId: string, userId?: number): Promise<{ file: FileData; needsPassword: boolean; isExpired: boolean } | null> {
  const file = await findFileByShortId(shortId);
  if (!file) {
    return null;
  }

  const isExpired = file.expire_at ? new Date(file.expire_at) < new Date() : false;
  const needsPassword = file.share_mode === 'password';

  if (file.share_mode === 'private') {
    // 文件所有者或管理员可以预览自己的私密文件
    if (userId && (file.user_id === userId || userId === 1)) {
      return { file, needsPassword: false, isExpired };
    }
    return null;
  }

  return { file, needsPassword, isExpired };
}

export async function listFolderContents(storagePath: string): Promise<Array<{ name: string; type: 'file' | 'folder'; path: string }>> {
  const fullPath = path.join(STORAGE_PATH, storagePath);
  if (!fs.existsSync(fullPath)) {
    return [];
  }

  const files = await fs.promises.readdir(fullPath, { withFileTypes: true });
  const contents: Array<{ name: string; type: 'file' | 'folder'; path: string }> = [];

  for (const file of files) {
    const itemPath = path.join(storagePath, file.name);
    contents.push({
      name: file.name,
      type: file.isDirectory() ? 'folder' : 'file',
      path: itemPath,
    });
  }

  return contents;
}

interface PageTreeNode {
  name: string;
  path: string;
  type: 'page' | 'folder';
  children?: PageTreeNode[];
}

// 扫描目录时只跳过系统噪声，其余目录一律展开给用户
const SKIP_DIRS = new Set([
  '__MACOSX', '.DS_Store',
  'node_modules',
]);

function walkDir(basePath: string, relPath: string): PageTreeNode[] {
  const fullPath = path.join(STORAGE_PATH, basePath, relPath);
  if (!fs.existsSync(fullPath)) return [];

  const entries = fs.readdirSync(fullPath, { withFileTypes: true });
  const nodes: PageTreeNode[] = [];

  const folders: PageTreeNode[] = [];
  const pages: PageTreeNode[] = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const itemRel = relPath ? path.join(relPath, entry.name) : entry.name;
    if (entry.isDirectory()) {
      const children = walkDir(basePath, itemRel);
      if (children.length > 0) {
        folders.push({ name: entry.name, path: itemRel, type: 'folder', children });
      }
    } else if (/\.(html|htm)$/i.test(entry.name)) {
      pages.push({ name: entry.name.replace(/\.(html|htm)$/i, ''), path: itemRel, type: 'page' });
    }
  }

  return [...folders, ...pages];
}

export function getPageTree(storagePath: string): PageTreeNode[] {
  const fullPath = path.join(STORAGE_PATH, storagePath);
  if (!fs.existsSync(fullPath)) return [];

  const stat = fs.statSync(fullPath);
  if (stat.isFile()) {
    // 单文件：返回这一页
    const name = path.basename(storagePath, path.extname(storagePath));
    return [{ name, path: storagePath, type: 'page' }];
  }

  // 目录：递归扫描
  return walkDir(storagePath, '');
}

// 扫描目录，返回所有 HTML 页面树
export function getPageTreeForDir(dirPath: string): PageTreeNode[] {
  const fullPath = path.join(STORAGE_PATH, dirPath);
  if (!fs.existsSync(fullPath)) return [];
  const stat = fs.statSync(fullPath);
  if (stat.isFile()) return [];
  return walkDir(dirPath, '');
}

// 找到 HTML 项目的入口：index.html / 第一个 .html
export function findHtmlEntry(storagePath: string): string | null {
  const fullPath = path.join(STORAGE_PATH, storagePath);
  if (!fs.existsSync(fullPath)) return null;

  // 单文件：原样返回
  if (fs.statSync(fullPath).isFile()) {
    return storagePath;
  }

  // 目录：找入口
  return pickEntryIn(fullPath, storagePath);
}

function pickEntryIn(fullDir: string, relDir: string): string | null {
  // 优先 index.html / index.htm（约定俗成的主入口）
  for (const c of ['index.html', 'index.htm']) {
    const p = path.join(fullDir, c);
    if (fs.existsSync(p)) return path.join(relDir, c);
  }
  // 兜底：按文件名字母序的第一个 .html
  const files = fs.readdirSync(fullDir, { withFileTypes: true });
  const htmlNames = files
    .filter(f => f.isFile() && /\.(html|htm)$/i.test(f.name))
    .map(f => f.name)
    .sort();
  if (htmlNames.length === 0) return null;
  return path.join(relDir, htmlNames[0]);
}

export async function trackVisit(shortId: string): Promise<void> {
  const file = await findFileByShortId(shortId);
  if (file) {
    await incrementVisitCount(file.id);
  }
}

// ================= 版本管理 =================

export async function uploadNewVersion(
  fileId: number,
  userId: number,
  uploadedFile: Express.Multer.File,
  note?: string
): Promise<FileData | undefined> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return undefined;
  }

  const originalName = Buffer.from(uploadedFile.originalname, 'latin1').toString('utf8');
  const versionShortId = await uniqueShortId(userId);
  // 复用：保存文件到磁盘（zip 自动解压）
  const saved = await saveUploadedFile(uploadedFile, userId, `v${versionShortId}`, originalName);
  const { type, storagePath, extractDir } = saved;

  // 更新 files.storage_path 为新内容
  const updatedFile = await updateFile(fileId, {
    storage_path: storagePath,
    original_name: originalName,
    size: uploadedFile.size,
    type: type as any,
  });

  // file_versions 只 +1 行（新版本），不再额外创建"归档旧版本"行
  const nextVersionNumber = await getNextVersionNumber(fileId);
  await createVersion({
    file_id: fileId,
    version_number: nextVersionNumber,
    storage_path: storagePath,
    original_name: originalName,
    size: uploadedFile.size,
    type: type as any,
    note: note || '当前版本',
    created_by: userId,
  });

  // 如果是 Vite 项目，触发 build（保留旧行为）
  if (extractDir && type === 'html') {
    const projectRoot = findViteProjectRoot(extractDir);
    if (projectRoot) {
      const logFile = path.join(extractDir, '.protohub-build.log');
      setImmediate(() => {
        runBuild(projectRoot, logFile, 5 * 60 * 1000).then(async (res) => {
          if (res.ok) {
            const distEntry = findDistEntry(projectRoot);
            if (distEntry) {
              const newStoragePath = path.relative(STORAGE_PATH, distEntry);
              await updateFile(fileId, { storage_path: newStoragePath, size: fs.statSync(distEntry).size });
            }
          }
        }).catch(() => {});
      });
    }
  }

  return updatedFile;
}

export async function getFileVersions(fileId: number, userId: number): Promise<any[]> {
  const file = await findFileById(fileId);
  if (!file || file.user_id !== userId) {
    return [];
  }
  return getVersionsByFileId(fileId);
}

export async function switchToVersion(versionId: number, userId: number): Promise<FileData | undefined> {
  const version = await getVersionById(versionId);
  if (!version) return undefined;

  const file = await findFileById(version.file_id);
  if (!file || file.user_id !== userId) return undefined;

  // 更新 files 表的 storage_path, size, type, original_name 为所选版本
  const updated = await updateFile(file.id, {
    storage_path: version.storage_path,
    original_name: version.original_name,
    size: version.size,
    type: version.type as FileData['type'],
  });

  return updated;
}

// 删除版本：null=成功；'NOT_FOUND'=不存在或无权限；'CURRENT'=正被当前文件引用
export async function removeFileVersion(versionId: number, userId: number): Promise<'NOT_FOUND' | 'CURRENT' | null> {
  const version = await getVersionById(versionId);
  if (!version) return 'NOT_FOUND';

  const file = await findFileById(version.file_id);
  if (!file || file.user_id !== userId) return 'NOT_FOUND';

  // 不能删除当前活动版本
  if (file.storage_path === version.storage_path) {
    return 'CURRENT';
  }

  // 如果磁盘上是独立文件，删除之，但要防止删除和其他版本共享的路径
  const otherVersions = await getVersionsByFileId(version.file_id);

  // zip 解压型的 storage_path 指向入口文件（如 1/xxx/项目/index.html），
  // 只删入口文件会留下整个解压目录变孤儿（历史事故 w6JJ9w：删了旧版本记录，目录 200MB 残留）。
  // 正确姿势：按"解压根目录"（路径第二段）整目录删除，前提是活动版本和其他版本都不再引用该根目录。
  const dirName = (version.storage_path || '').split('/')[1];
  const activeDirName = (file.storage_path || '').split('/')[1];
  const rootStillUsed =
    activeDirName === dirName ||
    otherVersions.some((v) => v.id !== version.id && (v.storage_path || '').split('/')[1] === dirName);

  try {
    if (dirName && !rootStillUsed) {
      const rootDir = path.join(STORAGE_PATH, String(file.user_id), dirName);
      if (fs.existsSync(rootDir)) {
        fs.rmSync(rootDir, { recursive: true, force: true });
      }
    } else {
      // 根目录仍被其他版本/活动版本引用：只删本版本自己的独立文件（非解压目录型）
      const fullPath = path.join(STORAGE_PATH, version.storage_path);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // 静默忽略：磁盘清理失败不阻塞记录删除
  }

  await deleteVersion(versionId);
  return null;
}

export async function setVersionNote(versionId: number, userId: number, note: string): Promise<any | undefined> {
  const version = await getVersionById(versionId);
  if (!version) return undefined;

  const file = await findFileById(version.file_id);
  if (!file || file.user_id !== userId) return undefined;

  return updateVersionNote(versionId, note);
}
