-- Admin-only trusted export. Missing hours are never converted to zero.
-- Recompute arrivals so later GPS verifications cannot leave an outdated target.
select h.terminal_id,h.hour_start,h.boardings,
 (select count(*) from public.trips t join public.buses b on b.id=t.bus_id
  where t.destination_terminal_id=h.terminal_id and t.actual_arrival_at>=h.hour_start
  and t.actual_arrival_at<h.hour_start+interval '1 hour' and t.arrival_method is not null
  and not t.terminal_review_required and t.status in('arrived','completed')
  and b.plate_number !~* '^(DEMO|TEST)([[:space:]_-]|$)') as verified_bus_arrivals,
 'attested_real_terminal_counts' as data_kind
from private.terminal_hour_observations h order by h.terminal_id,h.hour_start;
