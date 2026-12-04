export type Role = 'user' | 'employee' | 'admin'
export type TripStatus = 'scheduled' | 'active' | 'arrived' | 'completed' | 'cancelled' | 'delayed'
export interface Profile {
  id: string
  first_name: string
  last_name: string
  role: Role
  created_at: string
}
export interface Terminal {
  id: string
  name: string
  address: string
  latitude: number
  longitude: number
  status: 'active' | 'inactive'
  created_at: string
  archived_at?: string | null
}
export interface Bus {
  id: string
  plate_number: string
  capacity: number
  name?: string | null
  home_terminal_id?: string | null
  status?: 'active' | 'inactive'
  terminal_review_required?: boolean
}
export interface Route {
  id: string
  route_name: string
  origin: string
  destination: string
  origin_terminal_id?: string | null
  destination_terminal_id?: string | null
  origin_lat?: number | null
  origin_lng?: number | null
  destination_lat?: number | null
  destination_lng?: number | null
  origin_latitude?: number | null
  origin_longitude?: number | null
  destination_latitude?: number | null
  destination_longitude?: number | null
  is_approved?: boolean
  road_path?: [number, number][] | null
}
export interface Trip {
  id: string
  bus_id: string
  route_id: string
  departure_at: string
  scheduled_arrival_at?: string | null
  actual_arrival_at?: string | null
  origin_terminal_id?: string | null
  destination_terminal_id?: string | null
  terminal_review_required?: boolean
  onboard_count: number
  status: TripStatus
  driver_id?: string | null
  created_by?: string
  archived_at?: string | null
  archived_by?: string | null
  arrival_method?: 'gps_dwell' | 'employee_confirmed' | null
}
export interface BusLocation {
  trip_id: string
  latitude: number
  longitude: number
  updated_at: string
  speed_kmh?: number | null
  accuracy_m?: number | null
  course_degrees?: number | null
}
export interface PublicFeed {
  terminals: Terminal[]
  buses: Bus[]
  routes: Route[]
  trips: Trip[]
  locations: BusLocation[]
}
export type Entity = 'profiles' | 'terminals' | 'buses' | 'routes' | 'trips'
