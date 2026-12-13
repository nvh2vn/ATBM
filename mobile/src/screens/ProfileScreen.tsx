import React, { useState } from 'react';
import { useAuth } from '../AuthContext';
import { patch, post } from '../api';
import type { User } from '../types';
import { Button, Card, Field, H, KV, Screen, T, confirm, useAction } from '../ui';
import { ROLE_LABEL } from '../format';
import { colors } from '../theme';

export function ProfileScreen() {
  const { user, logout, setUser } = useAuth();
  const { busy, run } = useAction();
  const [name, setName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  if (!user) {
    return null;
  }
  return (
    <Screen>
      <Card>
        <T bold size={18}>{user.full_name}</T>
        <T muted>{user.email}</T>
        <KV k="Vai trò" v={ROLE_LABEL[user.role]} />
      </Card>

      <H>Thông tin cá nhân</H>
      <Card>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Button
          title="Lưu thay đổi"
          loading={busy}
          disabled={name.trim().length < 2}
          onPress={() =>
            run(async () => {
              const r = await patch<{ user: User }>('/auth/me', { full_name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) });
              setUser(r.user);
            }, 'Đã cập nhật thông tin.')
          }
        />
      </Card>

      <H>Đổi mật khẩu</H>
      <Card>
        <Field label="Mật khẩu hiện tại" value={oldPw} onChangeText={setOldPw} secureTextEntry />
        <Field label="Mật khẩu mới (tối thiểu 8 ký tự)" value={newPw} onChangeText={setNewPw} secureTextEntry />
        <Field label="Xác nhận mật khẩu mới" value={confirmPw} onChangeText={setConfirmPw} secureTextEntry />
        {confirmPw.length > 0 && confirmPw !== newPw ? <T color={colors.danger} size={12} style={{ marginBottom: 10 }}>Mật khẩu xác nhận không khớp.</T> : null}
        <Button
          title="Đổi mật khẩu"
          variant="secondary"
          loading={busy}
          disabled={!oldPw || newPw.length < 8 || confirmPw !== newPw}
          onPress={() =>
            run(async () => {
              await post('/auth/change-password', { old_password: oldPw, new_password: newPw });
              setOldPw('');
              setNewPw('');
              setConfirmPw('');
              await logout();
            }, 'Đã đổi mật khẩu. Vui lòng đăng nhập lại.')
          }
        />
      </Card>

      <Button title="Đăng xuất" variant="danger" onPress={() => confirm('Đăng xuất?', 'Bạn sẽ cần đăng nhập lại.', () => logout())} />
    </Screen>
  );
}
