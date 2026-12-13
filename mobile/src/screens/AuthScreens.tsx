import React, { useState } from 'react';
import { Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import { useAuth } from '../AuthContext';
import { errorMessage } from '../api';
import { Button, Card, Field, Screen, T, useAction } from '../ui';
import { colors } from '../theme';

function Brand() {
  return (
    <View style={{ alignItems: 'center', marginVertical: 28 }}>
      <Text style={{ fontSize: 34, fontWeight: '900', color: colors.primary }}>🎤 MusicBox</Text>
      <T muted>Karaoke mini · đặt phòng & quản lý</T>
    </View>
  );
}

export function LoginScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Login'>) {
  const { login } = useAuth();
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  // Lỗi đăng nhập hiện ngay dưới ô mật khẩu, không dùng hộp thoại
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Brand />
      <Card>
        <Field label="Email" value={email} onChangeText={v => { setEmail(v); setError(''); }} keyboardType="email-address" placeholder="ban@email.com" />
        <Field label="Mật khẩu" value={password} onChangeText={v => { setPassword(v); setError(''); }} secureTextEntry placeholder="••••••••" />
        {error ? <T color={colors.danger} size={13} style={{ marginTop: -6, marginBottom: 10 }}>{error}</T> : null}
        <Button title="Đăng nhập" loading={busy} disabled={!email || !password} onPress={submit} />
        <Button title="Chưa có tài khoản? Đăng ký" variant="ghost" onPress={() => navigation.navigate('Register')} />
      </Card>
    </Screen>
  );
}

export function RegisterScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Register'>) {
  const { register } = useAuth();
  const { busy, run } = useAction();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const mismatch = confirmPw.length > 0 && confirmPw !== password;
  return (
    <Screen>
      <Brand />
      <Card>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
        <Field label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Field label="Mật khẩu (tối thiểu 8 ký tự)" value={password} onChangeText={setPassword} secureTextEntry />
        <Field label="Nhập lại mật khẩu" value={confirmPw} onChangeText={setConfirmPw} secureTextEntry />
        {mismatch ? <T color={colors.danger}>Mật khẩu nhập lại không khớp</T> : null}
        <Button
          title="Tạo tài khoản"
          loading={busy}
          disabled={!name || !email || password.length < 8 || mismatch || !confirmPw}
          onPress={() => run(() => register(name, email, phone, password))}
        />
        <Button title="Đã có tài khoản? Đăng nhập" variant="ghost" onPress={() => navigation.goBack()} />
      </Card>
    </Screen>
  );
}
