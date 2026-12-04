# System Overview

**BUSTRA – A Web-Based Bus Tracking, Terminal Scheduling, and AI-Based Arrival Time Prediction System**

The central question is: **When will my bus arrive at the terminal?**

Guests select a registered terminal to view arriving/departing buses, origin/destination, scheduled times, estimated arrival and status. The homepage includes upcoming arrivals and a live bus map. No passenger account, pin or request is needed. Stale GPS never appears as a current live position.

Admin manages terminals, buses, existing accounts and roles. User Management is the single page for editing account details, changing roles and viewing role-change history. The former Role Management link redirects there. A bus has a registered Home Terminal but can travel between other terminals. Admins can create schedules and assign Employee drivers. They can edit or cancel their own unstarted schedules; other schedules remain for monitoring. User Management appears only to Admin; protected routes and server permissions also deny direct unauthorized access.

Admins and Employees create schedules from registered buses/terminals. The database generates the route name, rejects overlaps, inactive resources, equal terminals and inverted schedule times, and preserves finished records. The creating Admin may update or cancel its own unstarted schedule; creating/assigned Employees retain their lifecycle-limited schedule permissions. Only the assigned Employee starts a trip, publishes GPS, changes the passenger count or verifies arrival.

The operational lifecycle is **Scheduled → Active → Arrived → Completed**, with cancellation allowed before completion. Arrived is backed by verified GPS evidence. An acceptance button or proximity while passing a terminal cannot provide a travel-time label.

The destination ETA service uses the latest trusted bus location and registered destination, validates the assigned road corridor, and obtains road distance/duration. It uses routing until an evaluated destination-terminal Linear Regression model improves on the same-observation routing baseline. Scheduled and predicted times remain distinct, displayed in Philippine time.

Collection runs after the assigned driver's GPS updates; passengers need not keep a page open. Verified terminal dwell supplies arrival labels. Browser GPS stops when the operator closes the page, loses permission or disconnects. Public reads have Realtime updates where authorized and a 15-second polling fallback.

The application has no pickup requests, passenger pin selection, request notifications, acceptance/rejection controls or pickup-management navigation. Historical records are retained privately for preservation, outside the active application.
