import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { Tooltip,  Form, Input, Button, Card, Spin, Alert, Typography, message, Tree, Space, Popover } from 'antd';
import { LockOutlined, MenuOutlined, FileOutlined, FolderOutlined, FolderOpenOutlined, HistoryOutlined, DownloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/zh-cn';
import { formatDateTime } from '@/utils/format';

dayjs.extend(relativeTime);
dayjs.locale('zh-cn');
import type { DataNode } from 'antd/es/tree';
import { getPreviewInfo, verifyPassword } from '@/api/preview';
import type { PreviewInfo, FileType } from '@/types';
import DrawioViewer from '@/components/DrawioViewer';

const { Title } = Typography;

interface PageTreeNode {
  name: string;
  path: string;
  type: 'page' | 'folder';
  children?: PageTreeNode[];
}

export default function Preview() {
  const { shortId } = useParams<{ shortId: string }>();
  const [previewInfo, setPreviewInfo] = useState<PreviewInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [drawioContent, setDrawioContent] = useState<string>('');
  const [pageTree, setPageTree] = useState<PageTreeNode[]>([]);
  const [treeOpen, setTreeOpen] = useState(false);
  const [activePage, setActivePage] = useState<string>('');
  const [expandedKeys, setExpandedKeys] = useState<React.Key[]>([]);
  const [iframeError, setIframeError] = useState(false);

  const getFileUrl = (storagePath: string): string => `/api/preview/files/${storagePath}`;

  const fetchPreviewInfo = useCallback(async () => {
    if (!shortId) return;
    setLoading(true);
    try {
      const data = await getPreviewInfo(shortId);
      setPreviewInfo(data);
      document.title = data.name ? `${data.name} · ProtoHub` : 'ProtoHub 原型分享';

      if (data.needs_password) {
        setShowPasswordForm(true);
      } else if (data.is_expired) {
        message.error('链接已过期');
      } else if (data.type === 'drawio') {
        const resp = await fetch(getFileUrl(data.storage_path));
        setDrawioContent(await resp.text());
      }
    } catch (e: any) {
      message.error(e?.message || '获取预览信息失败');
    } finally {
      setLoading(false);
    }
  }, [shortId]);

  const fetchPageTree = async () => {
    if (!shortId) return;
    try {
      const resp = await fetch(`/api/preview/${shortId}/tree`);
      const d = await resp.json();
      if (d.success && d.data) setPageTree(d.data);
    } catch {}
  };

  useEffect(() => {
    fetchPreviewInfo();
  }, [fetchPreviewInfo]);

  // 第一次打开 tree 时才拉
  useEffect(() => {
    if (treeOpen && pageTree.length === 0) fetchPageTree();
  }, [treeOpen]);

  // 第一次有 tree 数据时默认展开第一层
  useEffect(() => {
    if (treeOpen && pageTree.length > 0 && expandedKeys.length === 0) {
      const first = pageTree[0];
      const keys: React.Key[] = [first.path];
      if (first.children) first.children.forEach((c) => keys.push(c.path));
      setExpandedKeys(keys);
    }
  }, [treeOpen, pageTree, expandedKeys.length]);

  const handlePasswordSubmit = async () => {
    if (!password) { message.error('请输入密码'); return; }
    setPasswordLoading(true);
    try {
      const response = await verifyPassword(shortId!, password);
      if (response.success) {
        setPreviewInfo(response.data);
        setShowPasswordForm(false);
        message.success('验证成功');
      } else {
        message.error('密码错误');
      }
    } catch (e: any) {
      message.error(e?.message || '验证失败');
    } finally {
      setPasswordLoading(false);
    }
  };

  const getEntryUrl = (): string => {
    if (!previewInfo) return '';
    return getFileUrl(previewInfo.entry_path || previewInfo.storage_path);
  };

  const getFileTypeLabel = (type: FileType): string => {
    const labels: Record<FileType, string> = {
      html: 'HTML 原型', axure: 'Axure 原型', pdf: 'PDF 文档',
      drawio: '流程图', zip: '压缩包', folder: '文件夹', other: '其他',
    };
    return labels[type] || '原型';
  };

  const toTreeData = (nodes: PageTreeNode[]): DataNode[] =>
    nodes.map((n) => ({
      key: n.path,
      title: n.name,
      icon: n.type === 'folder' ? <FolderOutlined /> : <FileOutlined />,
      isLeaf: n.type === 'page',
      children: n.children ? toTreeData(n.children) : undefined,
      selectable: n.type === 'page',
    }));

  const onTreeSelect = (keys: React.Key[]) => {
    if (keys.length > 0) setActivePage(String(keys[0]));
  };

  const renderContent = () => {
    if (!previewInfo) return null;
    if (previewInfo.is_expired) {
      return <Alert message="链接已过期" type="error" showIcon style={{ margin: 40 }} />;
    }

    const entryUrl = getEntryUrl();
    const fileUrl = getFileUrl(previewInfo.storage_path);
    const iframeUrl = activePage ? getFileUrl(activePage) : entryUrl;

    switch (previewInfo.type) {
      case 'html':
      case 'axure':
        return (
          <div className="preview-layout">
            <div className={`preview-sidebar ${treeOpen ? '' : 'collapsed'}`}>
              <div className="preview-sidebar-body">
                <Tree
                  showIcon
                  expandedKeys={expandedKeys}
                  onExpand={(keys) => setExpandedKeys(keys)}
                  treeData={toTreeData(pageTree)}
                  selectedKeys={activePage ? [activePage] : []}
                  onSelect={onTreeSelect}
                  switcherIcon={<FolderOpenOutlined />}
                />
              </div>
            </div>
            <div className="preview-main">
              <iframe
                key={iframeUrl}
                src={iframeUrl}
                className="preview-iframe"
                title={previewInfo.name}
                sandbox="allow-forms allow-modals allow-popups allow-presentation allow-same-origin allow-scripts"
                onLoad={() => setIframeError(false)}
                onError={() => setIframeError(true)}
              />
              {iframeError && (
                <div className="preview-iframe-error">
                  <div className="preview-iframe-error-inner">
                    <div style={{ fontSize: 32, marginBottom: 12 }}>⚠️</div>
                    <div style={{ fontWeight: 600, marginBottom: 8 }}>预览加载失败</div>
                    <div style={{ color: '#888', fontSize: 13, marginBottom: 16 }}>
                      文件可能已被删除或权限不足
                    </div>
                    <Space>
                      <Button type="primary" onClick={() => {
                        setIframeError(false);
                        setActivePage('');
                      }}>返回入口页</Button>
                      <Button onClick={() => {
                        setIframeError(false);
                        // 通过重新设 src 触发 reload（用 key 强制重新挂载）
                        setActivePage((p) => p + '');
                      }}>重试</Button>
                    </Space>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      case 'pdf':
        return <iframe src={fileUrl} className="preview-iframe-full" title={previewInfo.name} />;
      case 'drawio':
        return <DrawioViewer xml={drawioContent} />;
      default:
        return (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <p>暂不支持此文件类型的在线预览</p>
          </div>
        );
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (showPasswordForm) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
        <Card style={{ width: 400 }}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <Title level={2} style={{ margin: 0 }}>ProtoHub</Title>
            <p style={{ color: '#999', marginTop: 8 }}>原型预览</p>
          </div>
          <Alert message="此原型需要密码才能访问" type="info" showIcon style={{ marginBottom: 16 }} />
          <Form layout="vertical" onFinish={handlePasswordSubmit}>
            <Form.Item>
              <Input.Password prefix={<LockOutlined />} placeholder="请输入访问密码"
                value={password} onChange={(e) => setPassword(e.target.value)} onPressEnter={handlePasswordSubmit} />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" block loading={passwordLoading}>验证密码</Button>
            </Form.Item>
          </Form>
        </Card>
      </div>
    );
  }

  return (
    <div className="preview-page">
      <div className="preview-topbar">
        <button
          className="preview-tree-toggle"
          onClick={() => setTreeOpen(!treeOpen)}
          title="切换文件树"
          aria-label="切换文件树"
        >
          <MenuOutlined />
        </button>
        <span className="preview-topbar-title">{previewInfo?.name || 'ProtoHub'}</span>
        <span className="preview-topbar-type">{previewInfo ? getFileTypeLabel(previewInfo.type) : ''}</span>
        {previewInfo?.updated_at && (
          <Popover
            trigger="click"
            placement="bottomRight"
            title="更新历史"
            content={
              previewInfo.versions && previewInfo.versions.length > 0 ? (
                <div className="preview-version-list">
                  {previewInfo.versions.map((v) => (
                    <div key={v.version_number} className="preview-version-item">
                      <span className="preview-version-num">v{v.version_number}</span>
                      <span className="preview-version-time">{formatDateTime(v.created_at)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: '#999', padding: '4px 0' }}>暂无历史版本</div>
              )
            }
          >
            <span className="preview-topbar-updated" title={formatDateTime(previewInfo.updated_at)}>
              <HistoryOutlined />
              更新于 {dayjs(previewInfo.updated_at).fromNow()}
            </span>
          </Popover>
        )}
        {previewInfo?.download_enabled && (
          <Tooltip title="下载原型文件（zip 压缩包，解压后为完整文件夹）">
            <button
              className="preview-download-btn"
              onClick={() => {
              const qs = password ? `?password=${encodeURIComponent(password)}` : '';
              window.location.href = `/api/preview/${shortId}/download${qs}`;
            }}
          >
            <DownloadOutlined />
            下载
            </button>
          </Tooltip>
        )}
      </div>
      {renderContent()}
    </div>
  );
}
