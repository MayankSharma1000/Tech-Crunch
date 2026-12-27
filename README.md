TechCrunch

An AI-powered research assistant for discovering relevant AI research papers and industry news.

TechCrunch collects research papers and technology news, identifies potentially duplicate stories, clusters related content, generates AI-assisted summaries, and personalizes content feeds using user interests and feedback.

Features

* Research paper ingestion through the arXiv API.
* News ingestion from configured publisher feeds.
* Duplicate detection and news clustering.
* Personalized research and news feeds.
* User profiles and topic preferences.
* Feedback-based personalization.
* AI-assisted news summaries.
* MongoDB persistence.

Technology Stack

Component	Technology
Frontend	React, Vite, JavaScript, CSS
Backend	Node.js, Express.js
Database	MongoDB, Mongoose
Research ingestion	arXiv API
News ingestion	Configured publisher feeds
AI summarization	OpenRouter
Local orchestration	Docker Compose

Prerequisites

* Node.js and npm
* Docker and Docker Compose
* MongoDB
* OpenRouter credentials for AI summarization

Setup and Execution

1. Clone the repository and enter the project directory.
2. Install dependencies in the backend and frontend directories using npm install.
3. Configure the required environment variables in backend/.env.
4. Start the configured services using the existing Docker Compose configuration or the appropriate npm scripts.
5. Check backend health:
    curl -fsS http://localhost:3001/api/health
6. Start or access the frontend using its configured development server.
7. Sign in and inspect the research feed, news feed, profile, and feedback features.
8. Run the available backend checks and evaluation scripts.

Optional backend settings:

* ENABLE_SCHEDULER: true or false. By default the web server runs daily ingestion only outside production.
* MAX_HOURS_SINCE_INGESTION: age at which the health check reports ingestion as overdue (default 36).
* ARXIV_MAX_PER_CATEGORY: newest papers kept per arXiv category and run (default 50).
* MAX_TOPIC_CALLS: AI topic-labelling requests per run (default 30). Topics from src/config/topicTaxonomy.js never use the AI service.
* RETENTION_ENABLED: set to true to permanently delete old items. By default each run only counts them. Items a user liked, saved or dismissed are always kept.
* PAPER_RETENTION_DAYS and NEWS_RETENTION_DAYS: defaults 60 and 90.
* INGEST_TIMEOUT_MINUTES: hard limit for one ingestion job (default 110).
* TRUST_PROXY_HOPS: number of proxies in front of the API (default 1 in production, otherwise 0).
* PYTHON_TIMEOUT_MS: limit for one story-grouping call (default 60000).
* SUMMARY_BATCH_SIZE: summaries generated per ingestion run (default 20).

Run the automated tests with npm test --prefix backend. They start a temporary local MongoDB (mongod must be installed, otherwise the database tests are skipped) and never use the database in backend/.env.

Never commit environment files containing secrets.

Production Build

Run from the repository root:

npm run build --prefix frontend

Validate the Docker Compose configuration with:

docker compose config -q

Production Operation

Website and API (Vercel): one Vercel project serves both. Its root directory is frontend, and frontend/api/index.js runs the Express app from backend/ as a function. The project setting that includes source files outside the root directory must be on. Set MONGODB_URI, JWT_SECRET (32+ characters) and VITE_API_BASE_URL=/api in Vercel, and allow connections to the database from any address, because functions have no fixed address. The function runs in Mumbai (bom1); change regions in frontend/vercel.json if the database is elsewhere.

Other hosts: npm start in backend/ still runs the API as an ordinary server (Docker, Render). Also set NODE_ENV=production and FRONTEND_URL there, and use /api/health/live as the health check path.

Ingestion: .github/workflows/ingest.yml runs npm run ingest every day at 02:17 UTC, and on demand from the Actions tab. It needs the repository secrets MONGODB_URI, OPENROUTER_API_KEY and OPENROUTER_MODEL (if that model is unavailable, the models in OPENROUTER_FALLBACK_MODELS are tried), and the database must accept connections from GitHub's runners. Scheduled workflows only run from the default branch, and GitHub pauses them after 60 days without repository activity.

Every run is recorded in the ingestionruns collection for 90 days. Only one run can be active at a time; a run that stops reporting for 10 minutes is marked abandoned.

Health endpoints:

* /api/health/live: the process is running.
* /api/health: 503 when the database is unreachable; otherwise 200 with status ok or degraded and a list of problems.
* /api/health?strict=1: also returns 503 when degraded. Use this for uptime monitoring.

Data Sources

Research metadata is collected from arXiv. News comes from 23 feeds covering AI, cybersecurity, cloud computing and software engineering; see backend/src/config/newsSources.js.

Source availability and feed formats may change.

Evaluation

The evaluation plan covers:

* Paper-ranking Precision@10 and nDCG@10 using manually reviewed relevance labels.
* Cold-start versus post-feedback ranking.
* News-clustering quality and duplicate detection.
* Summary faithfulness against original sources.
* Feed response latency.
* Ingestion runtime, failures, retries, and duplicate prevention.

Evaluation artifacts are stored under backend/evaluation-results/. News-clustering review data can be generated using backend/evaluateNewsClustering.js.

Generated datasets are not proof of quality. Report metrics only after the required labels have been reviewed and the calculations completed. Record actual timings and test outcomes rather than assuming targets have passed.

Limitations

Recommendation quality depends on profile information and content metadata. Clustering can miss duplicates or merge unrelated stories. AI summaries can omit context or introduce unsupported claims. External services can affect availability and performance.

TechCrunch is a research discovery aid, not a replacement for reading original sources.

Project Status

Under active development. A successful build or health check demonstrates basic operation, not production readiness or verified recommendation, clustering, and summary quality.

See docs/ARCHITECTURE.md for the system architecture, data flow, and evaluation requirements.