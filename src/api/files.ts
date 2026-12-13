import { get, post, put, del, upload, getAuthToken } from './axios';
import type { File, FileListResponse, FileDetailResponse, UploadResponse, ShareSettings, FileListParams } from '@/types';

export async function uploadFile(
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<UploadResponse> {
  if (!onProgress) {
    return upload<UploadResponse>('/files/upload', formData);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const token = getAuthToken();
    const baseURL = import.meta.env.VITE_API_BASE || 'http://localhost:3000/api';
    xhr.open('POST', `${baseURL}/files/upload`, true);
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(100);
          resolve(data);
        } else {
          // 透传后端具体原因；带追踪号时附上，凭它到服务端日志对账
          const msg = data?.message || `HTTP ${xhr.status}`;
          reject(new Error(data?.requestId ? `${msg}（追踪 #${data.requestId}）` : msg));
        }
      } catch (err) {
        reject(err);
      }
    };
    xhr.onerror = () => reject(new Error('网络中断：上传连接被断开（VPN 抖动或服务重启中），请稍后重试'));
    xhr.ontimeout = () => reject(new Error('上传超时：网络过慢或中断，请检查 VPN 后重试'));
    // 15 分钟兜底超时：VPN 链路卡死时进度条不会永远挂着
    xhr.timeout = 15 * 60 * 1000;
    xhr.send(formData);
  });
}

export async function getFileList(params: FileListParams): Promise<FileListResponse> {
  return get<FileListResponse>('/files', params as Record<string, unknown>);
}

export async function getFileById(id: number): Promise<FileDetailResponse> {
  return get<FileDetailResponse>(`/files/${id}`);
}

export async function updateFile(id: number, data: { name?: string; folder_id?: number }): Promise<File> {
  const response = await put<{ data: File }>(`/files/${id}`, data);
  return response.data;
}

export async function deleteFile(id: number): Promise<void> {
  await del(`/files/${id}`);
}

// 所有者下载：拉 zip blob 并触发浏览器保存
export async function downloadFile(id: number, filename: string): Promise<void> {
  const axios = (await import('./axios')).default;
  const blob = await axios.get(`/files/${id}/download`, { responseType: 'blob' }) as unknown as Blob;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function setShareSettings(id: number, settings: ShareSettings): Promise<File> {
  const response = await post<{ data: File }>(`/files/${id}/share`, settings);
  return response.data;
}

export async function getShareInfo(id: number): Promise<{ short_id: string; share_mode: string; expire_at: string | null; url: string }> {
  const response = await get<{ data: { short_id: string; share_mode: string; expire_at: string | null; url: string } }>(`/files/${id}/share`);
  return response.data;
}

export async function searchFiles(keyword: string): Promise<File[]> {
  const response = await get<{ data: File[] }>('/files/search', { keyword });
  return response.data;
}

export async function uploadNewVersion(fileId: number, formData: FormData): Promise<File> {
  return upload<File>(`/files/${fileId}/versions`, formData);
}

export async function getFileVersions(fileId: number): Promise<any[]> {
  const response = await get<{ data: any[] }>(`/files/${fileId}/versions`);
  return response.data;
}

export async function switchFileVersion(fileId: number, versionId: number): Promise<File> {
  const response = await post<{ data: File }>(`/files/${fileId}/versions/${versionId}/switch`, {});
  return response.data;
}

export async function deleteFileVersion(versionId: number): Promise<void> {
  await del(`/files/versions/${versionId}`);
}

export async function setVersionNote(versionId: number, note: string): Promise<any> {
  const response = await put<{ data: any }>(`/files/versions/${versionId}/note`, { note });
  return response.data;
}
