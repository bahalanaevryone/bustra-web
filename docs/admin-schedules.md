# Admin schedule creation

Admin can use **Create Schedule** in the dashboard navigation, or **Schedule Monitoring → Add schedule**. The existing schedule form selects a registered bus, origin/destination terminals, Philippine-time departure/arrival, and an optional Employee driver. An unassigned schedule can be saved and assigned before starting.

The database records the signed-in creator itself. Admin can edit or cancel its own unstarted schedules. Employee-created schedules remain protected from unrelated Admin edits; creating/assigned Employees retain their existing lifecycle-limited permissions. Completed/cancelled history is preserved. Start, GPS, passenger-count and verified-arrival operations continue requiring the assigned eligible Employee.

`20261204150233_admin_schedule_creation.sql` introduces a private scheduler guard used only by `manage_trip` and `cancel_schedule`. It accepts verified, active Employee/Admin accounts through the current database role; it does not trust editable metadata or widen the Employee-only operator guard. Ordinary users, unconfirmed/banned accounts, direct table writes and registry shortcuts remain denied.

All terminal, resource availability, chronology, bus/driver overlap, Employee-driver assignment and arrival-evidence checks remain in place. No operational or training rows are seeded by the migration. Validation uses isolated PostgreSQL and browser fixtures; no fake production schedules or historical journeys are created.

Verification passed: 54 unit checks, 45 isolated PostgreSQL checks, a production build, and 24 responsive schedule browser checks. Hosted inspection confirms the scheduler guard is active, the Employee-only operator guard remains active, guests cannot execute the schedule writer, and browser roles cannot directly call the private guard. The 17-page student Word/PDF documentation was updated to the same role behaviour.
