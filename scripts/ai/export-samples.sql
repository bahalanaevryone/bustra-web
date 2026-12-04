-- Trusted export only. No passenger records or legacy pickup labels.
select s.trip_id,s.bus_id,s.origin_terminal_id,s.destination_terminal_id,
 s.remaining_road_distance_m,s.routing_minutes,s.speed_kmh,s.observed_at,
 s.actual_arrival_at,s.actual_remaining_minutes
from public.eta_training_samples s join public.trips t on t.id=s.trip_id join public.buses b on b.id=s.bus_id
where s.sample_state='verified' and t.status='completed' and t.actual_arrival_at=s.actual_arrival_at
 and s.destination_terminal_id=t.destination_terminal_id and not t.terminal_review_required
 and b.plate_number !~* '^(DEMO|TEST)([[:space:]_-]|$)'
order by s.observed_at,s.id;
