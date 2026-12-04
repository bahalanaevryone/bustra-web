export function About() {
  return (
    <div className="container page-space about-page">
      <header className="about-page-header">
        <span className="eyebrow">ABOUT BUSTRA</span>
        <h1>A clearer view of your next arrival.</h1>
      </header>
      <section className="card about-content" aria-label="About the project">
        <h2>
          BUSTRA: A Web-Based Bus Tracking, Terminal Scheduling, and AI-Based Arrival Time
          Prediction System
        </h2>
        <p>
          This student project helps passengers answer: “When will my bus arrive at the terminal?”
          Registered terminals, published schedules and current bus GPS are available without login.
        </p>
        <p>
          Admins manage terminals, buses and accounts, and can create schedules. Employees also
          create schedules and manage assigned operations. Only assigned, authorized adult operators
          can share bus GPS; tracking controls must be used while safely parked.
        </p>
        <p>
          Location sharing requires the operator’s browser to remain active with precise GPS
          permission. Closed browsers do not keep reporting. Outdated positions are marked clearly.
        </p>
        <p>
          Arrival estimates use actual road routing. AI predictions appear only after a model
          trained on verified destination-terminal arrivals passes chronological evaluation against
          routing. Scheduled and predicted arrival times are shown separately.
        </p>
      </section>
    </div>
  )
}
