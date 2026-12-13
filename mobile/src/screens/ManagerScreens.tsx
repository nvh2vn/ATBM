import React, { useState } from 'react';
import { View } from 'react-native';
import type { AuditLog, RoomType, Shift, User } from '../types';
import { del, patch, post } from '../api';
import { useAuth } from '../AuthContext';
import { Badge, Button, Card, Chip, Empty, ErrorBox, Field, H, KV, Row, Screen, Stepper, T, confirm, useAction, useGet } from '../ui';
import { ROLE_LABEL, ROOM_STATUS, dowLabel, fmtDateTime, fmtTime, isoDateVn, money, vnToIso } from '../format';
import { colors } from '../theme';

interface Summary {
  date: string;
  revenue_today: number;
  bookings_today: number;
  active_stays: number;
  rooms: { status: string; n: number }[];
}
interface RevenueRow { period: string; gross: number; refunds: number; net: number }
interface RoomRow { room_code: string; room_type: string; stays: number; billed: number }
interface StaffRow { user_id: string; full_name: string; transactions: number; net: number }
interface Occupancy { used_hours: number; capacity_hours: number; occupancy_rate: number; days: number }

function Bar({ value, max, color = colors.primary }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((Math.max(value, 0) / max) * 100)) : 0;
  return (
    <View style={{ height: 8, backgroundColor: '#EDE9FE', borderRadius: 4, marginTop: 4 }}>
      <View style={{ width: `${pct}%`, height: 8, backgroundColor: color, borderRadius: 4 }} />
    </View>
  );
}

export function DashboardScreen() {
  const from = isoDateVn(-6);
  const to = isoDateVn(0);
  const sum = useGet<Summary>('/reports/summary');
  const rev = useGet<{ total_net: number; rows: RevenueRow[] }>(`/reports/revenue?from=${from}&to=${to}`);
  const rooms = useGet<{ rows: RoomRow[] }>(`/reports/by-room?from=${from}&to=${to}`);
  const staff = useGet<{ rows: StaffRow[] }>(`/reports/by-staff?from=${from}&to=${to}`);
  const occ = useGet<Occupancy>(`/reports/occupancy?from=${from}&to=${to}`);
  const reload = () => { sum.reload(); rev.reload(); rooms.reload(); staff.reload(); occ.reload(); };
  const maxRev = Math.max(0, ...(rev.data?.rows.map(r => r.net) ?? [0]));
  const maxRoom = Math.max(0, ...(rooms.data?.rows.map(r => r.billed) ?? [0]));
  const err = sum.error || rev.error;

  return (
    <Screen onRefresh={reload} refreshing={sum.loading}>
      {err ? <ErrorBox message={err} onRetry={reload} /> : null}
      {sum.data ? (
        <Row style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <Card style={{ width: '48.5%' }}>
            <T muted>Doanh thu hôm nay</T>
            <T bold size={20} color={colors.primary}>{money(sum.data.revenue_today)}</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Đang hát</T>
            <T bold size={20}>{sum.data.active_stays} phòng</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Đơn hôm nay</T>
            <T bold size={20}>{sum.data.bookings_today}</T>
          </Card>
          <Card style={{ width: '48.5%' }}>
            <T muted>Công suất 7 ngày</T>
            <T bold size={20}>{occ.data ? `${Math.round(occ.data.occupancy_rate * 100)}%` : '—'}</T>
          </Card>
        </Row>
      ) : null}

      <H>Doanh thu 7 ngày (thực thu)</H>
      <Card>
        {rev.data?.rows.length === 0 ? <Empty text="Chưa có giao dịch" /> : null}
        {rev.data?.rows.map(r => (
          <View key={r.period} style={{ marginBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{r.period.slice(5).split('-').reverse().join('/')}</T>
              <T bold>{money(r.net)}</T>
            </Row>
            <Bar value={r.net} max={maxRev} />
          </View>
        ))}
        {rev.data ? <KV k="Tổng" v={money(rev.data.total_net)} bold /> : null}
      </Card>

      <H>Theo phòng (tiền giờ hát)</H>
      <Card>
        {rooms.data?.rows.map(r => (
          <View key={r.room_code} style={{ marginBottom: 8 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{r.room_code} · {r.room_type} ({r.stays} lượt)</T>
              <T bold>{money(r.billed)}</T>
            </Row>
            <Bar value={r.billed} max={maxRoom} color={colors.accent} />
          </View>
        ))}
      </Card>

      <H>Theo nhân viên</H>
      <Card>
        {staff.data?.rows.map(r => <KV key={r.user_id} k={`${r.full_name} (${r.transactions} gd)`} v={money(r.net)} />)}
      </Card>
    </Screen>
  );
}

type Tab = 'users' | 'rooms' | 'shifts' | 'prices' | 'audit';

export function AdminScreen() {
  const [tab, setTab] = useState<Tab>('users');
  return (
    <Screen pad>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label="Nhân sự" active={tab === 'users'} onPress={() => setTab('users')} />
        <Chip label="Phòng" active={tab === 'rooms'} onPress={() => setTab('rooms')} />
        <Chip label="Xếp ca" active={tab === 'shifts'} onPress={() => setTab('shifts')} />
        <Chip label="Giá phòng" active={tab === 'prices'} onPress={() => setTab('prices')} />
        <Chip label="Nhật ký" active={tab === 'audit'} onPress={() => setTab('audit')} />
      </Row>
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'rooms' ? <RoomsTab /> : null}
      {tab === 'shifts' ? <ShiftsTab /> : null}
      {tab === 'prices' ? <PricesTab /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
    </Screen>
  );
}

function UsersTab() {
  const { user: me } = useAuth();
  const { busy, run } = useAction();
  const { data, error, reload } = useGet<{ users: (User & { active: boolean })[] }>('/users');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');

  return (
    <>
      <H>Thêm nhân sự</H>
      <Card>
        <Field label="Họ tên" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
        <Field label="Mật khẩu ban đầu (≥ 8 ký tự)" value={pw} onChangeText={setPw} secureTextEntry />
        <Row>
          <Chip label="Nhân viên" active={role === 'staff'} onPress={() => setRole('staff')} />
          <Chip label="Quản lý" active={role === 'manager'} onPress={() => setRole('manager')} />
        </Row>
        <Button
          title="Tạo tài khoản"
          loading={busy}
          disabled={!name || !email || pw.length < 8}
          onPress={() =>
            run(async () => {
              await post('/users', { full_name: name.trim(), email: email.trim(), password: pw, role });
              setName(''); setEmail(''); setPw('');
              await reload();
            }, 'Đã tạo tài khoản.')
          }
        />
      </Card>
      <H>Người dùng</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.users.map(u => (
        <Card key={u.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T bold>{u.full_name}</T>
              <T muted size={12}>{u.email}</T>
            </View>
            <Badge text={ROLE_LABEL[u.role]} color={u.role === 'manager' ? colors.accent : u.role === 'staff' ? colors.info : colors.muted} />
          </Row>
          {u.id !== me?.id ? (
            <Row style={{ marginTop: 6 }}>
              <Button
                style={{ flex: 1 }}
                variant={u.active ? 'secondary' : 'primary'}
                title={u.active ? 'Khóa tài khoản' : 'Mở khóa'}
                onPress={() => confirm(u.active ? 'Khóa tài khoản?' : 'Mở khóa?', u.full_name, () => run(async () => { await patch(`/users/${u.id}`, { active: !u.active }); await reload(); }))}
              />
              {u.role !== 'customer' ? (
                <Button
                  style={{ flex: 1, marginLeft: 8 }}
                  variant="ghost"
                  title={u.role === 'manager' ? 'Hạ xuống NV' : 'Lên quản lý'}
                  onPress={() => confirm('Đổi vai trò?', u.full_name, () => run(async () => { await patch(`/users/${u.id}`, { role: u.role === 'manager' ? 'staff' : 'manager' }); await reload(); }), true)}
                />
              ) : null}
            </Row>
          ) : (
            <T muted size={12}>(Tài khoản của bạn)</T>
          )}
          {!u.active ? <T color={colors.danger} size={12}>Đã khóa</T> : null}
        </Card>
      ))}
    </>
  );
}

function ShiftsTab() {
  const { busy, run } = useAction();
  const users = useGet<{ users: (User & { active: boolean })[] }>('/users?role=staff');
  const shifts = useGet<{ shifts: Shift[] }>('/shifts');
  const [staffId, setStaffId] = useState('');
  const [dayOffset, setDayOffset] = useState(0);
  const [startH, setStartH] = useState(9);
  const [hours, setHours] = useState(8);

  const schedule = () =>
    run(async () => {
      const [y, mo, d] = isoDateVn(dayOffset).split('-').map(Number);
      const start = vnToIso(y, mo, d, startH, 0);
      await post('/shifts', { user_id: staffId, start_at: start, end_at: new Date(Date.parse(start) + hours * 3600000).toISOString() });
      await shifts.reload();
    }, 'Đã xếp ca.');

  return (
    <>
      <H>Xếp ca mới</H>
      <Card>
        <T muted>Nhân viên</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 6 }}>
          {users.data?.users.filter(u => u.active).map(u => (
            <Chip key={u.id} label={u.full_name} active={staffId === u.id} onPress={() => setStaffId(u.id)} />
          ))}
        </Row>
        <T muted>Ngày</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 6 }}>
          {[0, 1, 2, 3, 4, 5, 6].map(i => {
            const iso = isoDateVn(i);
            const dow = dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay());
            return <Chip key={i} label={`${dow} ${iso.slice(8)}/${iso.slice(5, 7)}`} active={dayOffset === i} onPress={() => setDayOffset(i)} />;
          })}
        </Row>
        <Stepper label="Giờ bắt đầu" value={startH} min={0} max={23} format={h => `${h}:00`} onChange={setStartH} />
        <Stepper label="Số giờ" value={hours} min={1} max={12} onChange={setHours} />
        <Button title="Xếp ca" loading={busy} disabled={!staffId} onPress={schedule} />
      </Card>
      <H>Lịch ca</H>
      {shifts.data?.shifts.length === 0 ? <Empty text="Chưa có ca nào" /> : null}
      {shifts.data?.shifts.map(s => (
        <Card key={s.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{s.full_name}</T>
            <Badge text={s.status === 'open' ? 'Đang mở' : s.status === 'closed' ? 'Đã đóng' : 'Đã xếp'} color={s.status === 'open' ? colors.success : s.status === 'closed' ? colors.muted : colors.info} />
          </Row>
          <T muted>{fmtDateTime(s.start_at)} → {fmtTime(s.end_at)}</T>
          {s.status === 'scheduled' ? (
            <Button title="Xóa ca" variant="ghost" onPress={() => confirm('Xóa ca?', '', () => run(async () => { await del(`/shifts/${s.id}`); await shifts.reload(); }), true)} />
          ) : null}
        </Card>
      ))}
    </>
  );
}

function RoomsTab() {
  const { busy, run } = useAction();
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rooms = useGet<{ rooms: { id: string; code: string; status: string; room_type: string; capacity: number }[] }>('/rooms');
  const [code, setCode] = useState('');
  const [typeId, setTypeId] = useState('');
  const tid = typeId || types.data?.room_types[0]?.id || '';
  return (
    <>
      <H>Thêm phòng mới</H>
      <Card>
        <Field label="Mã phòng (ví dụ: P09)" value={code} onChangeText={setCode} autoCapitalize="characters" maxLength={20} />
        <T muted>Loại phòng</T>
        <Row style={{ flexWrap: 'wrap', marginTop: 8, marginBottom: 12 }}>
          {types.data?.room_types.map(t => (
            <Chip key={t.id} label={`${t.name} · ${t.capacity} người · ${money(t.price_per_hour)}/giờ`} active={tid === t.id} onPress={() => setTypeId(t.id)} />
          ))}
        </Row>
        <Button
          title="Thêm phòng"
          loading={busy}
          disabled={!code.trim() || !tid}
          onPress={() =>
            run(async () => {
              await post('/rooms', { code: code.trim().toUpperCase(), room_type_id: tid });
              setCode('');
              await rooms.reload();
            }, 'Đã thêm phòng mới.')
          }
        />
      </Card>
      <H>Danh sách phòng ({rooms.data?.rooms.length ?? 0})</H>
      {rooms.data?.rooms.map(r => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{r.code} · {r.room_type}</T>
            <T muted>{r.capacity} người · {ROOM_STATUS[r.status]}</T>
          </Row>
        </Card>
      ))}
    </>
  );
}

function PricesTab() {
  const { busy, run } = useAction();
  const types = useGet<{ room_types: RoomType[] }>('/rooms/types');
  const rules = useGet<{ price_rules: { id: string; name: string; start_hour: number; end_hour: number; multiplier: number; weekend_only: number }[] }>('/rooms/price-rules');
  const [edit, setEdit] = useState<Record<string, string>>({});
  return (
    <>
      <H>Đơn giá theo loại phòng</H>
      {types.data?.room_types.map(t => (
        <Card key={t.id}>
          <T bold>{t.name} · {t.capacity} người</T>
          <Field label="Giá mỗi giờ (VNĐ)" value={edit[t.id] ?? String(t.price_per_hour)} onChangeText={v => setEdit({ ...edit, [t.id]: v })} keyboardType="number-pad" />
          <Button
            title="Cập nhật giá"
            variant="secondary"
            loading={busy}
            disabled={edit[t.id] === undefined || Number(edit[t.id]) === t.price_per_hour}
            onPress={() =>
              confirm('Đổi đơn giá?', `${t.name}: ${money(Number(edit[t.id]))}/giờ`, () =>
                run(async () => { await patch(`/rooms/types/${t.id}`, { price_per_hour: Number(edit[t.id]) }); await types.reload(); }),
              )
            }
          />
        </Card>
      ))}
      <H>Hệ số giờ cao điểm / cuối tuần</H>
      {rules.data?.price_rules.map(r => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T bold>{r.name}</T>
              <T muted>{r.start_hour}h – {r.end_hour}h{r.weekend_only ? ' · chỉ T7, CN' : ''}</T>
            </View>
            <T bold color={colors.primary}>×{r.multiplier}</T>
          </Row>
          <Button title="Xóa" variant="ghost" onPress={() => confirm('Xóa quy tắc giá?', r.name, () => run(async () => { await del(`/rooms/price-rules/${r.id}`); await rules.reload(); }), true)} />
        </Card>
      ))}
    </>
  );
}

function AuditTab() {
  const { data, loading, error, reload } = useGet<{ logs: AuditLog[] }>('/audit?limit=100');
  return (
    <>
      <H>Nhật ký thao tác (100 gần nhất)</H>
      <Button title={loading ? 'Đang tải…' : 'Tải lại'} variant="secondary" onPress={reload} />
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data?.logs.map(l => (
        <Card key={l.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold size={13}>{l.action}</T>
            <T muted size={11}>{fmtDateTime(l.created_at)}</T>
          </Row>
          <T muted size={12}>{l.full_name ?? 'Hệ thống/khách'}{l.ip ? ` · ${l.ip}` : ''}</T>
          {l.detail ? <T muted size={11}>{JSON.stringify(l.detail).slice(0, 160)}</T> : null}
        </Card>
      ))}
    </>
  );
}

