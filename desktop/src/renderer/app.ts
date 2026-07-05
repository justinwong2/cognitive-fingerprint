export const desktopRendererToolingStatus = "ready" as const;

type FeatureTone = "steady" | "watching" | "shifted";

type TrendPoint = {
  label: string;
  score: number;
  tier: "Learning" | "Steady" | "Watching" | "Check-in";
};

type FeatureSummary = {
  label: string;
  value: number;
  change: string;
  tone: FeatureTone;
};

type DashboardData = {
  userName: string;
  lastUpdated: string;
  currentTierLabel: string;
  currentTierCopy: string;
  baselineDays: number;
  usableDays: number;
  caregiverName: string;
  trend: TrendPoint[];
  features: FeatureSummary[];
  sessionStats: Array<{
    label: string;
    value: string;
  }>;
};

export const dashboardPrototypeData: DashboardData = {
  userName: "Mum",
  lastUpdated: "Today, 4:18 PM",
  currentTierLabel: "Worth a gentle check-in",
  currentTierCopy:
    "Several patterns have moved together for a few weeks. This is not a diagnosis; it may be worth a calm conversation or routine check-up.",
  baselineDays: 21,
  usableDays: 84,
  caregiverName: "Alicia",
  trend: [
    { label: "May W1", score: 82, tier: "Learning" },
    { label: "May W2", score: 84, tier: "Learning" },
    { label: "May W3", score: 83, tier: "Steady" },
    { label: "May W4", score: 85, tier: "Steady" },
    { label: "Jun W1", score: 82, tier: "Steady" },
    { label: "Jun W2", score: 79, tier: "Watching" },
    { label: "Jun W3", score: 81, tier: "Steady" },
    { label: "Jun W4", score: 76, tier: "Watching" },
    { label: "Jul W1", score: 70, tier: "Check-in" },
    { label: "Jul W2", score: 66, tier: "Check-in" },
  ],
  features: [
    { label: "Typing rhythm", value: 64, change: "More variable than usual", tone: "shifted" },
    { label: "Writing clarity", value: 72, change: "Slightly shifted", tone: "watching" },
    { label: "Mouse steadiness", value: 69, change: "More pauses than usual", tone: "shifted" },
    { label: "Routine shape", value: 83, change: "Within usual range", tone: "steady" },
  ],
  sessionStats: [
    { label: "Active sessions", value: "4" },
    { label: "Usable today", value: "Yes" },
    { label: "Uploaded", value: "Aggregate only" },
  ],
};

export function getRuntimeStatusText(): string {
  return "Dashboard prototype ready";
}

export function getDashboardTitle(data: DashboardData = dashboardPrototypeData): string {
  return `${data.userName}'s steadiness dashboard`;
}

function createTrendPath(points: TrendPoint[], width: number, height: number): string {
  const minScore = 60;
  const maxScore = 90;
  const xStep = width / (points.length - 1);

  return points
    .map((point, index) => {
      const x = Math.round(index * xStep);
      const y = Math.round(height - ((point.score - minScore) / (maxScore - minScore)) * height);
      return `${index === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");
}

function renderTrendChart(points: TrendPoint[]): string {
  const width = 720;
  const height = 220;
  const path = createTrendPath(points, width, height);
  const areaPath = `${path} L ${width} ${height} L 0 ${height} Z`;
  const latest = points[points.length - 1];

  return `
    <figure class="trend-chart" aria-label="Overall steadiness trend">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="trend-title">
        <title id="trend-title">Overall steadiness across recent weeks</title>
        <line class="chart-guide" x1="0" y1="44" x2="${width}" y2="44"></line>
        <line class="chart-guide" x1="0" y1="110" x2="${width}" y2="110"></line>
        <line class="chart-guide" x1="0" y1="176" x2="${width}" y2="176"></line>
        <path class="chart-area" d="${areaPath}"></path>
        <path class="chart-line" d="${path}"></path>
        ${points
          .map((point, index) => {
            const x = Math.round(index * (width / (points.length - 1)));
            const y = Math.round(height - ((point.score - 60) / 30) * height);
            return `<circle class="chart-point chart-point-${point.tier.toLowerCase().replace("-", "")}" cx="${x}" cy="${y}" r="5"></circle>`;
          })
          .join("")}
      </svg>
      <figcaption>
        <span>${points[0].label}</span>
        <strong>${latest.label}: ${latest.tier}</strong>
      </figcaption>
    </figure>
  `;
}

function renderFeatureCard(feature: FeatureSummary): string {
  return `
    <article class="feature-card feature-card-${feature.tone}">
      <div>
        <h3>${feature.label}</h3>
        <p>${feature.change}</p>
      </div>
      <div class="feature-meter" aria-label="${feature.label} score ${feature.value}">
        <span style="width: ${feature.value}%"></span>
      </div>
      <strong>${feature.value}</strong>
    </article>
  `;
}

export function renderApp(root: HTMLElement): void {
  const data = dashboardPrototypeData;

  root.innerHTML = `
    <main class="dashboard-shell">
      <aside class="sidebar" aria-label="Dashboard navigation">
        <div class="brand-lockup">
          <span class="brand-mark">CF</span>
          <div>
            <strong>Cognitive Fingerprint</strong>
            <span>${getRuntimeStatusText()}</span>
          </div>
        </div>
        <nav class="nav-list" aria-label="Primary">
          <a class="nav-item nav-item-active" href="#overview">Overview</a>
          <a class="nav-item" href="#patterns">Patterns</a>
          <a class="nav-item" href="#access">Access</a>
        </nav>
        <section class="privacy-note" aria-label="Privacy boundary">
          <strong>On-device privacy</strong>
          <span>No typed content or raw input events are shown here.</span>
        </section>
      </aside>

      <section class="dashboard-main" id="overview" aria-labelledby="app-title">
        <header class="dashboard-header">
          <div>
            <p class="eyebrow">Synthetic demo dashboard</p>
            <h1 id="app-title">${getDashboardTitle(data)}</h1>
          </div>
          <div class="header-meta">
            <span>${data.lastUpdated}</span>
            <strong>${data.usableDays} usable days</strong>
          </div>
        </header>

        <section class="summary-grid" aria-label="Current summary">
          <article class="status-card">
            <p class="eyebrow">Current state</p>
            <h2>${data.currentTierLabel}</h2>
            <p>${data.currentTierCopy}</p>
          </article>
          <article class="metric-card">
            <span>Baseline</span>
            <strong>${data.baselineDays} days</strong>
            <small>Personal rhythm learned</small>
          </article>
          <article class="metric-card">
            <span>Shared with</span>
            <strong>${data.caregiverName}</strong>
            <small>Same dashboard view</small>
          </article>
        </section>

        <section class="chart-section" aria-labelledby="trend-heading">
          <div class="section-heading">
            <div>
              <p class="eyebrow">Overall steadiness</p>
              <h2 id="trend-heading">Recent weekly trend</h2>
            </div>
            <div class="range-control" aria-label="Date range">
              <button type="button" class="range-button range-button-active">12 weeks</button>
              <button type="button" class="range-button">6 months</button>
            </div>
          </div>
          ${renderTrendChart(data.trend)}
        </section>

        <section class="content-grid">
          <section class="panel" id="patterns" aria-labelledby="patterns-heading">
            <div class="section-heading compact">
              <div>
                <p class="eyebrow">Pattern groups</p>
                <h2 id="patterns-heading">What changed together</h2>
              </div>
            </div>
            <div class="feature-grid">
              ${data.features.map(renderFeatureCard).join("")}
            </div>
          </section>

          <section class="panel timeline-panel" aria-labelledby="timeline-heading">
            <p class="eyebrow">Demo timeline</p>
            <h2 id="timeline-heading">Story beats</h2>
            <ol class="timeline-list">
              <li><span></span><strong>Stable baseline</strong><small>Eight weeks near usual range</small></li>
              <li><span></span><strong>Holiday dip</strong><small>Recovered without alert</small></li>
              <li><span></span><strong>Sustained shift</strong><small>Multiple patterns moved together</small></li>
            </ol>
          </section>
        </section>

        <section class="bottom-grid">
          <section class="panel" aria-labelledby="session-heading">
            <p class="eyebrow">Today</p>
            <h2 id="session-heading">Local session summary</h2>
            <div class="session-grid">
              ${data.sessionStats
                .map(
                  (stat) => `
                    <div class="session-stat">
                      <span>${stat.label}</span>
                      <strong>${stat.value}</strong>
                    </div>
                  `,
                )
                .join("")}
            </div>
          </section>

          <section class="panel access-panel" id="access" aria-labelledby="access-heading">
            <p class="eyebrow">Access</p>
            <h2 id="access-heading">Visible to you and ${data.caregiverName}</h2>
            <div class="access-row">
              <span class="avatar">A</span>
              <div>
                <strong>${data.caregiverName}</strong>
                <small>Read-only caregiver view</small>
              </div>
              <span class="access-status">Active</span>
            </div>
          </section>
        </section>
      </section>
    </main>
  `;
}
