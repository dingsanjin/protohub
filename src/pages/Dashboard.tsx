import { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Form, Input, Button, Modal, message, Dropdown } from 'antd';
import { KeyOutlined, LogoutOutlined, DownOutlined } from '@ant-design/icons';
import { useAuth } from '@/hooks/useAuth';
import { canAccessUsers, canAccessDashboard } from '@/utils/permissions';
import { changeMyPassword } from '@/api/users';

const navItems = [
  { key: '/dashboard', label: '原型托管', desc: 'Prototypes', permission: 'can_access_dashboard' },
  { key: '/users', label: '成员', desc: 'Members', permission: 'can_access_users' },
];

export default function Dashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout, isSuperAdmin } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdForm] = Form.useForm();
  const [pwdLoading, setPwdLoading] = useState(false);

  const handleChangePassword = async (values: { oldPassword: string; newPassword: string }) => {
    setPwdLoading(true);
    try {
      await changeMyPassword(values.oldPassword, values.newPassword);
      setPwdModalOpen(false);
      pwdForm.resetFields();
      message.success('密码修改成功，请重新登录');
      // 改密后强制重新登录（新密码换取新 token）
      await logout();
    } catch (e: any) {
      message.error(e?.message || '密码修改失败');
    } finally {
      setPwdLoading(false);
    }
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const visible = navItems.filter((i) => {
    if (isSuperAdmin()) return true;
    if (i.permission === 'can_access_dashboard') return canAccessDashboard();
    if (i.permission === 'can_access_users') return canAccessUsers();
    return true;
  });
  const currentKey = visible.find((i) => location.pathname.startsWith(i.key))?.key || '/dashboard';

  return (
    <div className="app-shell">
      <header className={`app-topbar ${scrolled ? 'is-scrolled' : ''}`}>
        <div className="topbar-left">
          <button className="brand" onClick={() => navigate('/dashboard')} aria-label="ProtoHub home">
            <span className="brand-mark">
              <span className="brand-dot" />
              <span className="brand-dot" />
              <span className="brand-dot" />
            </span>
            <span className="brand-text">
              <strong>ProtoHub</strong>
              <small>原型托管 / 分享 / 追踪</small>
            </span>
          </button>
        </div>

        <nav className="topbar-nav" aria-label="主导航">
          {visible.map((item) => (
            <button
              key={item.key}
              className={`topbar-link ${currentKey === item.key ? 'is-active' : ''}`}
              onClick={() => navigate(item.key)}
            >
              <span className="label">{item.label}</span>
              <span className="hint">{item.desc}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <Dropdown
            trigger={['hover']}
            menu={{
              items: [
                { key: 'pwd', icon: <KeyOutlined />, label: '修改密码' },
                { type: 'divider' },
                { key: 'logout', icon: <LogoutOutlined />, label: '退出登录', danger: true },
              ],
              onClick: ({ key }) => {
                if (key === 'pwd') setPwdModalOpen(true);
                if (key === 'logout') logout();
              },
            }}
          >
            <button className="user-pill" aria-label="账号菜单">
              <span className="avatar">{user?.username?.[0]?.toUpperCase() ?? 'U'}</span>
              <span className="meta">
                <strong>{user?.username}</strong>
                <small>账号操作 <DownOutlined style={{ fontSize: 10 }} /></small>
              </span>
            </button>
          </Dropdown>
        </div>
      </header>

      <main className="app-canvas">
        <Outlet />
      </main>

      <Modal
        title="修改密码"
        open={pwdModalOpen}
        onCancel={() => { setPwdModalOpen(false); pwdForm.resetFields(); }}
        footer={null}
        destroyOnClose
        width={420}
      >
        <Form form={pwdForm} layout="vertical" onFinish={handleChangePassword}>
          <Form.Item
            name="oldPassword"
            label="旧密码"
            rules={[{ required: true, message: '请输入旧密码' }]}
          >
            <Input.Password placeholder="请输入当前密码" />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label="新密码"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 6, message: '密码至少 6 位' },
            ]}
          >
            <Input.Password placeholder="至少 6 位" />
          </Form.Item>
          <Form.Item
            name="confirm"
            label="确认新密码"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: '请再次输入新密码' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                  return Promise.reject(new Error('两次密码不一致'));
                },
              }),
            ]}
          >
            <Input.Password placeholder="再次输入新密码" />
          </Form.Item>
          <Form.Item>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button onClick={() => { setPwdModalOpen(false); pwdForm.resetFields(); }}>取消</Button>
              <Button type="primary" htmlType="submit" loading={pwdLoading}>确认修改</Button>
            </div>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
