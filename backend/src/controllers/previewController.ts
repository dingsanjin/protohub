import { Request, Response } from 'express';
import path from 'path';
import jwt from 'jsonwebtoken';
import { getPreviewFile, verifySharePassword, trackVisit, listFolderContents, findHtmlEntry, getPageTree, getPageTreeForDir, buildFileDownload } from '../services/fileService';
import { getVersionsByFileId } from '../repositories/versionRepository';
import { reqLog } from '../utils/logger';

// 预览页版本历史：只暴露版本号和时间，不带 storage_path（旧版本路径不给外部）
async function versionBrief(fileId: number): Promise<{ version_number: number; created_at: string }[]> {
  const versions = await getVersionsByFileId(fileId);
  return versions.slice(0, 20).map(v => ({ version_number: v.version_number, created_at: v.created_at }));
}

const STORAGE_PATH = process.env.FILE_STORAGE_PATH || './uploads';

function safeJoin(storagePath: string, rel: string): string | null {
  const full = path.resolve(STORAGE_PATH, rel);
  if (!full.startsWith(path.resolve(STORAGE_PATH))) return null;
  return full;
}

function getOptionalUserId(req: Request): number | undefined {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const decoded = jwt.verify(authHeader.substring(7), process.env.JWT_SECRET!) as any;
      return decoded?.id;
    }
  } catch {}
  return undefined;
}

export async function handlePreview(req: Request, res: Response) {
  const { shortId } = req.params;
  const userId = getOptionalUserId(req);

  const result = await getPreviewFile(shortId, userId);

  if (!result) {
    return res.status(404).json({ success: false, message: '文件不存在或未公开' });
  }

  const { file, needsPassword, isExpired } = result;

  await trackVisit(shortId);

  // 对于 HTML 类（html / axure），找到入口文件路径
  let entryPath: string | null = null;
  if (file.type === 'html' || file.type === 'axure') {
    entryPath = findHtmlEntry(file.storage_path);
  }

  res.json({
    success: true,
    data: {
      id: file.id,
      name: file.name,
      type: file.type,
      storage_path: file.storage_path,
      entry_path: entryPath,
      needs_password: needsPassword,
      is_expired: isExpired,
      // 需密码的文件验证前不暴露任何元信息（更新时间/版本数/下载开关）
      updated_at: needsPassword ? undefined : file.updated_at,
      download_enabled: needsPassword ? undefined : !!file.download_enabled,
      versions: needsPassword ? [] : await versionBrief(file.id),
    },
  });
}

// 预览页下载：按 share_mode + download_enabled 鉴权。
// public+开放 → 任何人可下；password+开放 → 校验 query 里的 password；
// 未开放下载 → 403；私密且非所有者 → 与预览一致返回 404。
export async function handlePreviewDownload(req: Request, res: Response) {
  const { shortId } = req.params;
  const userId = getOptionalUserId(req);

  const result = await getPreviewFile(shortId, userId);
  if (!result) {
    return res.status(404).json({ success: false, message: '文件不存在或未公开' });
  }
  const { file, isExpired } = result;

  if (isExpired) {
    return res.status(410).json({ success: false, message: '链接已过期' });
  }
  if (!file.download_enabled) {
    reqLog(req).warn('download', '预览下载被拒（未开放）', { shortId });
    return res.status(403).json({ success: false, message: '该原型未开放下载' });
  }
  if (file.share_mode === 'password') {
    const ok = await verifySharePassword(shortId, String(req.query.password || ''));
    if (!ok) {
      return res.status(401).json({ success: false, message: '密码错误' });
    }
  }

  try {
    const { buffer, filename } = buildFileDownload(file);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    reqLog(req).info('download', '预览页下载', { shortId, bytes: buffer.length });
    res.send(buffer);
  } catch (e: any) {
    reqLog(req).error('download', '预览下载打包失败', { err: e, shortId });
    res.status(500).json({ success: false, message: e?.message || '打包失败', requestId: (req as any).requestId });
  }
}

export async function handleVerifyPassword(req: Request, res: Response) {
  const { shortId } = req.params;
  const { password } = req.body;

  const file = await verifySharePassword(shortId, password);

  if (!file) {
    return res.status(401).json({ success: false, message: '密码错误' });
  }

  const isExpired = file.expire_at ? new Date(file.expire_at) < new Date() : false;

  await trackVisit(shortId);

  res.json({
    success: true,
    data: {
      id: file.id,
      name: file.name,
      type: file.type,
      storage_path: file.storage_path,
      needs_password: false,
      is_expired: isExpired,
      updated_at: file.updated_at,
      download_enabled: !!file.download_enabled,
      versions: await versionBrief(file.id),
    },
  });
}

export async function handleServeFile(req: Request, res: Response) {
  const rel = req.params[0];
  const fullPath = safeJoin(STORAGE_PATH, rel);
  if (!fullPath) {
    return res.status(403).json({ success: false, message: '非法路径' });
  }

  if (!require('fs').existsSync(fullPath)) {
    return res.status(404).json({ success: false, message: '文件不存在' });
  }

  // 根据扩展名设置 Content-Type
  const ext = path.extname(fullPath).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.jsx': 'application/javascript; charset=utf-8',
    '.ts': 'application/javascript; charset=utf-8',
    '.tsx': 'application/javascript; charset=utf-8',
    '.map': 'application/json',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.pdf': 'application/pdf',
    '.drawio': 'application/xml',
  };
  const contentType = mimeTypes[ext] || 'application/octet-stream';
  res.setHeader('Content-Type', contentType);

  // 对 HTML：把 /开头的绝对路径重写为 storage 的完整 URL
  // 不能用 <base href> —— 它的 "fallback base URL" 会污染 history.replaceState('#x')
  //   → URL 退化成 base + #x，原页面的 path/query 全丢
  //   → 用户 HTML 里的 hash 路由（admin 切换 / tab 切换）会失效
  // 用完整 URL 最干净：既不影响 history 行为，又保证 href/src 指向正确的文件
  if (ext === '.html' || ext === '.htm') {
    const dir = path.dirname(rel);
    const prefix = `/api/preview/files/${dir ? dir + '/' : ''}`;
    require('fs').readFile(fullPath, 'utf8', (err: any, data: string) => {
      if (err) {
        return res.status(500).json({ success: false, message: '读取失败' });
      }
      let html = data;
      // href="/xxx" / src="/xxx" → 完整 storage URL
      // （保留 http://、https://、//、data:、#xxx、?xxx 不动）
      html = html.replace(
        /\b(href|src)\s*=\s*"(\/[^"#?][^"]*)"/gi,
        (_m, attr, p) => `${attr}="${prefix}${p.replace(/^\/+/, '')}"`
      );
      html = html.replace(
        /\b(href|src)\s*=\s*'(\/[^'#?][^']*)'/gi,
        (_m, attr, p) => `${attr}='${prefix}${p.replace(/^\/+/, '')}'`
      );
      res.send(html);
    });
  } else if (ext === '.css') {
    // CSS 里 url(/xxx) 重写为完整 storage URL（不依赖 base href）
    require('fs').readFile(fullPath, 'utf8', (err: any, data: string) => {
      if (err) return res.status(500).json({ success: false, message: '读取失败' });
      res.type('text/css; charset=utf-8').send(rewriteCss(data, `/api/preview/files/${path.dirname(rel)}/`));
    });
  } else {
    res.sendFile(fullPath);
  }
}

// 重写 CSS 里的 url(/xxx) 和 @import url("/xxx") / @import "/xxx" → 完整 storage URL
// 规则：去掉前导 /，加 prefix；避开 //（protocol-relative）和 http(s):
function rewriteCss(css: string, prefix: string): string {
  // 1) @import url("...") / @import "..." — 保留 media query 等后续部分
  css = css.replace(
    /(@import\s+(?:url\(\s*)?["'])(\/(?!\/)[^"')]+)(["'])/gi,
    (_m, before, p, after) => `${before}${prefix}${p.replace(/^\/+/, '')}${after}`
  );
  // 2) url(/xxx) / url("/xxx")
  css = css.replace(
    /url\(\s*['"]?(\/(?!\/)[^'")]+)['"]?\s*\)/g,
    (_m, p) => `url(${prefix}${p.replace(/^\/+/, '')})`
  );
  return css;
}

export async function handleListFolder(req: Request, res: Response) {
  // 通配路由下，路径在 req.params[0]
  const folderPath = (req.params as any)[0] || (req.params as any).path || '';
  try {
    const contents = await listFolderContents(folderPath);
    res.json({ success: true, data: contents });
  } catch (e: any) {
    reqLog(req).error('preview', '获取文件夹内容失败', { err: e, folderPath });
    res.status(500).json({ success: false, message: e?.message || '获取文件夹内容失败', requestId: (req as any).requestId });
  }
}

export async function handlePageTree(req: Request, res: Response) {
  const { shortId } = req.params;
  const userId = getOptionalUserId(req);

  const result = await getPreviewFile(shortId, userId);
  if (!result) {
    return res.status(404).json({ success: false, message: '文件不存在或未公开' });
  }

  try {
    const sp = result.file.storage_path;
    // storage_path 形如：
    //   "1/{shortId}/xxx/index.html" (新上传)
    //   "1/v{versionShortId}/xxx/index.html" (版本管理)
    //   "1/{shortId}.html" (单文件)
    // 是否"目录型"：只要 storage_path 包含子目录（不是直接在 1/{name}.html）
    const isExtractDir = sp.split('/').length > 2;

    if (!isExtractDir) {
      // 单文件：直接返回 entry_path 一项
      const entry = findHtmlEntry(sp) || sp;
      const name = path.basename(entry, path.extname(entry));
      res.json({ success: true, data: [{ name, path: entry, type: 'page' }] });
      return;
    }

    // 目录型：解压根目录 = storage_path 去掉文件名（path.dirname）
    // 这样不管是新上传（1/shortId/...）还是版本管理（1/vxxx/...）都正确
    const extractRoot = path.dirname(sp);
    const rawTree = getPageTreeForDir(extractRoot);
    // walkDir 返回的 path 是相对 extractRoot 的，给它补上 storage 绝对路径前缀
    const prefixPath = (node: any) => {
      node.path = path.join(extractRoot, node.path);
      if (node.children) node.children.forEach(prefixPath);
    };
    rawTree.forEach(prefixPath);
    res.json({ success: true, data: rawTree });
  } catch (e: any) {
    reqLog(req).error('preview', '获取页面树失败', { err: e, shortId });
    res.status(500).json({ success: false, message: e?.message || '获取页面树失败', requestId: (req as any).requestId });
  }
}
