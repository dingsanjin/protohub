import { useState, useEffect, useCallback } from 'react';
import { Button, Modal, Form, Input, Select, Space, message, Popconfirm, Table, Tag, Checkbox, Divider, Collapse } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, UserOutlined, KeyOutlined, MenuOutlined, FolderOutlined, CopyOutlined } from '@ant-design/icons';
import { getUserList, createUser, updateUser, deleteUser, resetUserPassword } from '@/api/users';
import { ROLE_MAP, STATUS_MAP } from '@/utils/constants';
import { formatDateTime } from '@/utils/format';
import type { User, CreateUserRequest, UpdateUserRequest } from '@/types';

// 重置后的默认密码（与后端 DEFAULT_RESET_PASSWORD 保持一致）
const RESET_DEFAULT_PASSWORD = 'protohub123';

const MENU_PERMISSIONS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'can_access_dashboard', label: '原型托管', desc: '可访问原型托管页面' },
  { key: 'can_access_users', label: '成员管理', desc: '可访问成员管理页面' },
];

const BUTTON_PERMISSIONS: Array<{ key: string; label: string; desc: string; page: string }> = [
  { key: 'can_upload', label: '上传原型', desc: '可上传新文件', page: '原型托管' },
  { key: 'can_delete', label: '删除文件', desc: '可删除自己上传的文件', page: '原型托管' },
  { key: 'can_share', label: '分享链接', desc: '可生成公开/密码分享', page: '原型托管' },
  { key: 'can_manage_folders', label: '管理文件夹', desc: '可新建/编辑/删除文件夹', page: '原型托管' },
];

type UserMenuPermissions = string[];
type UserButtonPermissions = string[];

const DEFAULT_MENU_PERMISSIONS: UserMenuPermissions = ['can_access_dashboard'];
const DEFAULT_BUTTON_PERMISSIONS: UserButtonPermissions = ['can_upload', 'can_delete', 'can_share', 'can_manage_folders'];

function loadMenuPermissions(userId: number): UserMenuPermissions {
  try {
    const raw = localStorage.getItem(`protohub_menu_permissions_${userId}`);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return DEFAULT_MENU_PERMISSIONS;
}

function saveMenuPermissions(userId: number, permissions: UserMenuPermissions) {
  localStorage.setItem(`protohub_menu_permissions_${userId}`, JSON.stringify(permissions));
}

function loadButtonPermissions(userId: number): UserButtonPermissions {
  try {
    const raw = localStorage.getItem(`protohub_button_permissions_${userId}`);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return DEFAULT_BUTTON_PERMISSIONS;
}

function saveButtonPermissions(userId: number, permissions: UserButtonPermissions) {
  localStorage.setItem(`protohub_button_permissions_${userId}`, JSON.stringify(permissions));
}

const groupedButtonPermissions = BUTTON_PERMISSIONS.reduce((acc, item) => {
  if (!acc[item.page]) {
    acc[item.page] = [];
  }
  acc[item.page].push(item);
  return acc;
}, {} as Record<string, typeof BUTTON_PERMISSIONS>);

export default function UserManagement() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [form] = Form.useForm();
  const [menuPermissionsOf, setMenuPermissionsOf] = useState<Record<number, UserMenuPermissions>>({});
  const [buttonPermissionsOf, setButtonPermissionsOf] = useState<Record<number, UserButtonPermissions>>({});
  const [accountResult, setAccountResult] = useState<{ title: string; username: string; password: string } | null>(null);
  const [pwdCopied, setPwdCopied] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getUserList();
      setUsers(data);
      const menuNext: Record<number, UserMenuPermissions> = {};
      const buttonNext: Record<number, UserButtonPermissions> = {};
      data.forEach((u) => {
        menuNext[u.id] = loadMenuPermissions(u.id);
        buttonNext[u.id] = loadButtonPermissions(u.id);
      });
      setMenuPermissionsOf(menuNext);
      setButtonPermissionsOf(buttonNext);
    } catch (e: any) {
      message.error(e?.message || '获取用户列表失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleAdd = () => {
    setEditingUser(null);
    form.resetFields();
    setModalVisible(true);
  };

  const handleEdit = (user: User) => {
    setEditingUser(user);
    form.setFieldsValue({
      username: user.username,
      email: (user as User & { email?: string }).email || '',
      status: user.status,
      menuPermissions: menuPermissionsOf[user.id] || DEFAULT_MENU_PERMISSIONS,
      buttonPermissions: buttonPermissionsOf[user.id] || DEFAULT_BUTTON_PERMISSIONS,
    });
    setModalVisible(true);
  };

  const handleSubmit = async (values: CreateUserRequest & { email?: string; status?: string; menuPermissions?: UserMenuPermissions; buttonPermissions?: UserButtonPermissions }) => {
    try {
      if (editingUser) {
        const updateData: UpdateUserRequest & { email?: string } = {
          username: values.username,
          status: values.status as 'active' | 'disabled',
          email: values.email || undefined,
        };
        if (values.password) {
          updateData.password = values.password;
        }
        await updateUser(editingUser.id, updateData);

        if (values.menuPermissions) {
          saveMenuPermissions(editingUser.id, values.menuPermissions);
        }
        if (values.buttonPermissions) {
          saveButtonPermissions(editingUser.id, values.buttonPermissions);
        }
        message.success('用户更新成功');
      } else {
          const user = await createUser({
            username: values.username,
            email: values.email,
          } as CreateUserRequest & { email?: string });
          // 后端密码可选（默认 protohub123），返回实际密码供复制
          const created = user as unknown as { username: string; password?: string };

        if (values.menuPermissions) {
          saveMenuPermissions(user.id, values.menuPermissions);
        }
        if (values.buttonPermissions) {
          saveButtonPermissions(user.id, values.buttonPermissions);
        }
        setAccountResult({ title: '账号已创建', username: created.username || values.username, password: created.password || RESET_DEFAULT_PASSWORD });
      }
      setModalVisible(false);
      fetchUsers();
    } catch (e: any) {
      message.error(e?.message || '操作失败');
    }
  };

  const handleResetPassword = async (user: User) => {
    try {
      await resetUserPassword(user.id);
      setAccountResult({ title: '密码已重置', username: user.username, password: RESET_DEFAULT_PASSWORD });
    } catch (e: any) {
      message.error(e?.message || '重置失败');
    }
  };

  // http 环境下 navigator.clipboard 被浏览器禁用；textarea 选中会被弹窗焦点管理抢走。
  // 用 copy 事件劫持：数据经 setData 直写剪贴板，不依赖选中状态。
  const copyResetPassword = async () => {
    const text = `账号：${accountResult?.username}\n密码：${accountResult?.password}`;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      } else {
        const handler = (e: ClipboardEvent) => {
          e.clipboardData?.setData('text/plain', text);
          e.preventDefault();
          ok = true;
        };
        document.addEventListener('copy', handler, { once: true });
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.readOnly = true;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        const ran = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ran) document.removeEventListener('copy', handler);
      }
    } catch {
      // ok 保持 false
    }
    if (ok) {
      setPwdCopied(true);
      setTimeout(() => setPwdCopied(false), 2000);
    } else {
      message.error('复制失败，请手动选中上方密码复制');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await deleteUser(id);
      message.success('用户删除成功');
      fetchUsers();
    } catch (e: any) {
      message.error(e?.message || '删除失败');
    }
  };

  const columns = [
    {
      title: '成员',
      key: 'user',
      width: 280,
      render: (_: unknown, record: User) => (
        <div className="member-cell">
          <div className="member-avatar">{record.username[0]?.toUpperCase()}</div>
          <div className="member-id">
            <strong>{record.username}</strong>
            <small>
              {ROLE_MAP[record.role] || record.role}
            </small>
          </div>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: string) => (
        <Tag color={status === 'active' ? 'success' : 'default'} className="status-tag">
          {STATUS_MAP[status] || status}
        </Tag>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      render: (date: string) => formatDateTime(date),
    },
    {
      title: '最近更新',
      dataIndex: 'updated_at',
      key: 'updated_at',
      width: 160,
      render: (date: string) => formatDateTime(date),
    },
    {
      title: '操作',
      key: 'action',
      width: 250,
      render: (_: unknown, record: User) => (
        <Space size={0}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)}>编辑</Button>
          <Popconfirm
            title="重置密码"
            description={`将重置为默认密码 ${RESET_DEFAULT_PASSWORD}，用户登录后可自行修改`}
            okText="重置"
            cancelText="取消"
            onConfirm={() => handleResetPassword(record)}
          >
            <Button type="text" size="small" icon={<KeyOutlined />}>重置密码</Button>
          </Popconfirm>
          <Popconfirm
            title="确定要删除该用户吗？"
            okText="删除"
            cancelText="取消"
            onConfirm={() => handleDelete(record.id)}
          >
            <Button type="text" size="small" danger icon={<DeleteOutlined />}>删除</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="users-modern">
      <div className="users-hero">
        <div>
          <span className="eyebrow">成员与权限</span>
          <h1>团队成员</h1>
          <p>管理成员账号与每个成员可以使用的功能。</p>
        </div>
        <button className="primary-cta" onClick={handleAdd}>
          <PlusOutlined /> 添加成员
        </button>
      </div>

      <div className="users-table-card">
        <Table
          rowKey="id"
          columns={columns}
          dataSource={users}
          loading={loading}
          pagination={{ pageSize: 20, showTotal: (t) => `共 ${t} 位成员` }}
        />
      </div>

      <Modal
        key={editingUser ? `user-${editingUser.id}` : 'new-user'}
        title={editingUser ? '编辑成员' : '添加成员'}
        open={modalVisible}
        destroyOnClose
        onCancel={() => setModalVisible(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
          >
            <Input prefix={<UserOutlined />} placeholder="请输入用户名" />
          </Form.Item>

          <Form.Item name="email" label="邮箱">
            <Input prefix={<KeyOutlined />} placeholder="选填，用于接收通知" />
          </Form.Item>

          {!editingUser && (
            <Form.Item name="role" label="角色" initialValue="admin">
              <Select
                options={[
                  { value: 'admin', label: '用户（默认，仅使用平台）' },
                  { value: 'super_admin', label: '管理员（可进成员管理）' },
                ]}
              />
            </Form.Item>
          )}

          {!editingUser ? (
            <div style={{ marginBottom: 20, color: '#888', fontSize: 12 }}>
              密码无需填写，创建后自动使用默认密码 <code>{RESET_DEFAULT_PASSWORD}</code>，可在结果弹窗复制发给对方
            </div>
          ) : (
            <Form.Item name="password" label="新密码">
              <Input.Password placeholder="留空则不修改密码" />
            </Form.Item>
          )}

          {editingUser && (
            <Form.Item
              name="status"
              label="状态"
              rules={[{ required: true, message: '请选择状态' }]}
            >
              <Select
                options={[
                  { value: 'active', label: '启用' },
                  { value: 'disabled', label: '禁用' },
                ]}
              />
            </Form.Item>
          )}

          {editingUser && editingUser.role !== 'super_admin' && (
            <>
              <Divider />
              <div className="permissions-section">
                <div className="permissions-header">
                  <MenuOutlined />
                  <span>菜单权限</span>
                  <small>控制用户可以访问哪些页面</small>
                </div>
                <Form.Item name="menuPermissions" noStyle>
                  <Checkbox.Group
                    options={MENU_PERMISSIONS.map((item) => ({
                      label: (
                        <div className="permission-item">
                          <span className="permission-label">{item.label}</span>
                          <span className="permission-desc">{item.desc}</span>
                        </div>
                      ),
                      value: item.key,
                    }))}
                  />
                </Form.Item>
              </div>

              <Divider />
              <div className="permissions-section">
                <div className="permissions-header">
                  <KeyOutlined />
                  <span>按钮权限</span>
                  <small>控制用户可以使用哪些功能按钮</small>
                </div>
                <Collapse
                  defaultActiveKey={Object.keys(groupedButtonPermissions)}
                  items={Object.entries(groupedButtonPermissions).map(([page, permissions]) => ({
                    key: page,
                    label: (
                      <span>
                        <FolderOutlined style={{ marginRight: 8 }} />
                        {page}
                      </span>
                    ),
                    children: (
                      <Form.Item name="buttonPermissions" noStyle>
                        <Checkbox.Group
                          options={permissions.map((item) => ({
                            label: (
                              <div className="permission-item">
                                <span className="permission-label">{item.label}</span>
                                <span className="permission-desc">{item.desc}</span>
                              </div>
                            ),
                            value: item.key,
                          }))}
                        />
                      </Form.Item>
                    ),
                  }))}
                />
              </div>
            </>
          )}

          {editingUser && editingUser.role === 'super_admin' && (
            <div className="super-admin-tip">
              <Tag color="gold">管理员拥有所有权限，无需配置</Tag>
            </div>
          )}

          <Form.Item style={{ marginBottom: 0 }}>
            <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
              <Button onClick={() => setModalVisible(false)}>取消</Button>
              <Button type="primary" htmlType="submit">保存</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!accountResult}
        title={accountResult?.title}
        onCancel={() => { setAccountResult(null); setPwdCopied(false); }}
        footer={null}
        width={420}
        destroyOnClose
      >
        <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
          <div style={{ marginBottom: 12 }}>
            <strong>{accountResult?.username}</strong> {accountResult?.title === '账号已创建' ? '已创建，初始密码：' : '的密码已重置为：'}
          </div>
          <div
            style={{
              fontFamily: 'ui-monospace, Menlo, monospace',
              fontSize: 26,
              fontWeight: 700,
              letterSpacing: 2,
              background: '#f5f7fa',
              border: '1px solid #e5e9f0',
              borderRadius: 8,
              padding: '10px 0',
              margin: '0 auto 16px',
              userSelect: 'all',
            }}
          >
            {accountResult?.password}
          </div>
          <div style={{ color: '#999', fontSize: 12, marginBottom: 16 }}>
            请复制后发给对方，TA 登录后可在右上角自行修改
          </div>
          <Space>
            <Button onClick={() => { setAccountResult(null); setPwdCopied(false); }}>关闭</Button>
            <Button type="primary" icon={pwdCopied ? undefined : <CopyOutlined />} onClick={copyResetPassword}>
              {pwdCopied ? '已复制 ✓ 去粘贴' : '复制密码'}
            </Button>
          </Space>
        </div>
      </Modal>
    </div>
  );
}
