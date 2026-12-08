export type Role = 'customer' | 'staff' | 'manager';

export interface User {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: Role;
  active?: boolean;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  user: User;
}

export type RoomStatus = 'available' | 'occupied' | 'cleaning' | 'maintenance';

export interface Room {
  id: string;
  code: string;
  status: RoomStatus;
  room_type: string;
  capacity: number;
  price_per_hour?: number;
  available?: boolean;
  price_estimate?: number;
  stay_id?: string | null;
  checkin_at?: string | null;
  end_at?: string | null;
  guest_name?: string | null;
  customer_name?: string | null;
}

export type BookingStatus = 'pending' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled';

export interface Booking {
  id: string;
  user_id: string | null;
  guest_name: string | null;
  guest_phone: string | null;
  room_id: string;
  room_code: string;
  room_type: string;
  start_at: string;
  end_at: string;
  guests: number;
  status: BookingStatus;
  total_estimate: number;
  deposit: number;
  note: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  created_at: string;
}

export interface Payment {
  id: string;
  booking_id: string | null;
  stay_id: string | null;
  kind: 'deposit' | 'final' | 'refund';
  amount: number;
  method: 'cash' | 'transfer' | 'sandbox';
  status: string;
  ref: string | null;
  created_at: string;
}

export interface Stay {
  id: string;
  booking_id: string;
  room_id: string;
  room_code: string;
  room_type: string;
  price_per_hour: number;
  status: 'active' | 'completed';
  checkin_at: string;
  checkout_at: string | null;
  start_at: string;
  end_at: string;
  guests: number;
  customer_name: string | null;
  total_amount: number | null;
  deposit_paid: number | null;
  amount_due: number | null;
  refund_due: number | null;
  paid: number;
}

export interface Shift {
  id: string;
  user_id: string;
  full_name?: string;
  start_at: string;
  end_at: string;
  opened_at: string | null;
  closed_at: string | null;
  status: 'scheduled' | 'open' | 'closed';
  note: string | null;
}

export interface RoomType {
  id: string;
  name: string;
  capacity: number;
  price_per_hour: number;
}

export interface AuditLog {
  id: string;
  user_id: string | null;
  full_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  detail: unknown;
  ip: string | null;
  created_at: string;
}
