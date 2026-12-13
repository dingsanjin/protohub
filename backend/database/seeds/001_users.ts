import type { Knex } from 'knex';

// 首次启动不设默认密码：admin 密码为空，登录页检测到后引导设置（仅一次）
export async function seed(knex: Knex): Promise<void> {
  await knex('users').insert([
    { username: 'admin', password: '', role: 'super_admin', status: 'active' },
  ]);
}
