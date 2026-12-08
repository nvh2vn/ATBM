export type RootStackParamList = {
  Login: undefined;
  Register: undefined;
  Tabs: undefined;
  BookRoom: { forGuest?: boolean } | undefined;
  BookingDetail: { id: string };
  StayDetail: { id: string };
  WalkIn: { room: { id: string; code: string; capacity: number } };
};
