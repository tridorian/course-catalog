# tridorian Course Platform Roadmap

This roadmap outlines the phased development of the platform, following a strict "Test-First" methodology. Each phase must meet its defined exit criteria before proceeding.

---

## Phase 1: Core Hierarchy & Schema Validation
**Objective:** Refactor the content loading system to support the 4-tier hierarchy (Track > Course > Module > Step).

### 1.1 Testing Infrastructure (Prerequisite)
- [x] **Step 1:** Implement unit tests for `fetchCourseManifest` and `fetchModuleContent` utilities.
- [x] **Step 2:** Create mock JSON structures for valid/invalid Tracks and Courses to test validation logic.
- [x] **Step 3:** Implement integration tests using Vitest/RTL to verify that a course loads correctly given a valid path.

### 1.2 Hierarchy Refactor
- [x] **Sub-step:** Update `src/App.jsx` to parse Track and Course IDs from the URL (e.g., `/#/agentic-engineering/agy-101`).
- [x] **Sub-step:** Refactor file fetching logic to use the new path structure: `public/content/tracks/[track]/[course]/`.
- [x] **Sub-step:** Implement a `ModuleSchema` validator to ensure JSON files contain required fields (`id`, `type`, `title`, `blocks`).

### Exit Criteria
- [x] Tests pass for manifest loading from arbitrary track/course paths.
- [x] Application gracefully handles "Course Not Found" errors.
- [x] **PR 1:** "Core: Implement 4-tier content loading and schema validation."

---

## Phase 2: Multi-Type Module Support
**Objective:** Implement specialized rendering for Lab, Presentation, and Resource modules.

### 2.1 Component Testing
- [x] **Step 1:** Write unit tests for `ModuleRenderer` to ensure it switches components based on `module.type`.
- [x] **Step 2:** Create visual regression tests (screenshots) for `Presentation` (Slides/Video) and `Resource` (Docs) components.

### 2.2 Presentation Modules
- [x] **Sub-step:** Create `src/components/modules/PresentationModule.jsx`.
- [x] **Sub-step:** Integrate `VideoEmbed` and `SlideDeckEmbed` into the layout.
- [x] **Sub-step:** Add support for "Presentation Notes" section below the embed.

### 2.3 Resource Modules
- [x] **Sub-step:** Create `src/components/modules/ResourceModule.jsx`.
- [x] **Sub-step:** Implement a "Document Gallery" or "Embedded Guide" view for Google Docs resources.

### Exit Criteria
- [x] Module type `presentation` successfully renders a slide deck.
- [x] Module type `resource` successfully renders a document list/embed.
- [x] **PR 2:** "UI: Add support for Presentation and Resource module types."

---

## Phase 3: Dynamic Navigation & Deep Linking
**Objective:** Enhance the user experience with better navigation and URL persistence.

### 3.1 Navigation Testing
- [x] **Step 1:** Write tests for the `Sidebar` to verify it correctly highlights the active module and respects "locked" status.
- [x] **Step 2:** Write tests for breadcrumb generation based on the 4-tier hierarchy.

### 3.2 Routing & Breadcrumbs
- [x] **Sub-step:** Implement `react-router-dom` (or simple state-based routing) to support deep links to specific modules.
- [x] **Sub-step:** Add a Breadcrumb component: `Track > Course > Module`.
- [x] **Sub-step:** Implement "Course Map" view - a high-level overview of all modules in a course.

### Exit Criteria
- [x] Users can share a URL that opens a specific module.
- [x] Breadcrumbs correctly reflect the hierarchy.
- [x] **PR 3:** "UX: Deep linking and hierarchical breadcrumb navigation."

---

## Phase 4: State Persistence & Google Drive Sync
**Objective:** Transition from `localStorage` to cloud-based progress saving and automated content updates.

### 4.1 Sync Testing
- [x] **Step 1:** Mock Google Drive API responses to test `ProgressService` save/load cycles.
- [x] **Step 2:** Implement a "Sync Status" indicator test (Idle, Syncing, Error, Success).

### 4.2 Progress Persistence & Authentication
- [x] **Sub-step:** Refine `src/services/googleDrive.js` to store `completedSteps` and `activeStep` in `appProperties`.
- [x] **Sub-step:** Implement "Resume from last session" prompt on course load.
- [x] **Sub-step:** Implement `AuthContext` with Google Identity Services (GIS), session persistence, and role management.
- [x] **Sub-step:** Implement 20% course preview gating in `AppContent` with interactive lock card and Google Sign-In call to action.
- [x] **Sub-step:** Integrate Auth chip and Drive sync indicator across Dashboard, TrackPage, and AppContent navigation headers.
- [x] **Sub-step:** Enforce role-based access control and administrator sign-in on AdminPanel (`/admin`).

### 4.3 Content Sync Engine (CI/CD)
- [x] **Sub-step:** Expand `scripts/sync-docs.js` to automatically create/update the `public/content/` folder structure based on the Google Doc tabs.
- [x] **Sub-step:** Integrate the sync script into GitHub Actions for automated content deployments.

### Exit Criteria
- [x] Progress is saved to Google Drive and survives page refreshes.
- [x] Changes in Google Docs are reflected in the app after a CI/CD run.
- [x] **PR 4:** "Cloud: Google Drive persistence and automated content sync."

---

## Maintenance & Polish
- [x] Audit all components for accessibility (A11y).
- [x] Optimize build size and asset loading.
- [x] Implement search across all modules in a track.
- [x] Add a track-level index/landing page for browsing multiple courses within a track.
- [x] Add root Dashboard page (`catalog.json`) for browsing all tracks.
- [x] Add `track.json` manifests for per-track course listings.
- [x] Implement clickable breadcrumbs (Track → Course → Module).
- [x] Dev-mode embed URL editor (pencil icon overlay).
- [x] "Complete Course" button on last module (marks 100%, returns to Course Map).
- [x] Add inter-course navigation (e.g., "Next Course" after completing all modules).
- [x] Enforce rate limit constraints and maximum size constraints on dynamic theme generator.
- [x] Resolve legacy Antigravity version constraint limitation (update v1.23.2 or lower checks to support v1.23.2+ and sync with agy-easy-install), integrate automated question & option consistency validation in catalog builder, and prune unreferenced legacy modules.
- [x] Option B: Drive-to-UI Catalog Sync Pipeline (`repository_dispatch` trigger in `content-sync.yml`, secure backend `/sync-catalog` proxy dispatch endpoint in `theme-proxy` & `gemini_proxy.js`, and Admin Panel rich sync card with live workflow link & fallback).

---

## Phase 5: Antigravity Flight School (15-Course Rollout & Repo Hygiene)
- [x] Modernize Agentic Engineering track to 15 modular L100–L400 courses (`agy-101`–`agy-441`), adding Track D Enterprise Admin (`agy-341`, `agy-441`) and 3rd-party MCP / 109 Plugin Marketplace / Interactive MCP Apps (`SEP-1865`) coverage in `agy-203`.
- [x] Sync all 15 Google Docs (7 native tabs, `status: Active`, permanent `docId`s preserved) and upload all 15 native Google Slides course decks (permanent `slideId`s recorded in `scripts/sync-config.json`).
- [x] Fix 1-year browser HTTP caching on `*.json` course manifests (`nginx.conf` + `contentLoader.js` `cache: 'no-cache'`).
- [x] Embed interactive Google Slides Deck Viewer (`SlideDeckEmbed`) in Module 1 of all 15 AGY courses, fix `ModuleRenderer` block rendering for `presentation` modules, and add YouTube/Drive video embed & placeholder support.
- [x] Purge all legacy Jules workflows/scripts/docs, `scratch/` artifacts, stale `critique.md`/`retort.md` drafts, unused legacy `app.js`, and one-off migration scripts; prune merged/stale Git branches.

---

## Upcoming / Needs Decision
- [ ] **Harden `scripts/sync-docs.js` tab-title parsing:** Read full module titles from the tab body H1 rather than Google Docs' 47-char truncated `tabProperties.title` before running automated `Content Sync` against live Docs.
- [ ] **Record & link Course Video Walkthroughs:** Drop Google Drive or YouTube links into the Module 1 `Video Walkthrough` placeholder of each Course Doc (`AGY-101`–`AGY-441`) so `VideoEmbed` lights up automatically.
- [ ] **Modernize sibling ADK Development track (`adk-101`–`adk-404`):** Audit and refresh ADK courses + embed companion Google Slides decks in Module 1 (mirroring the AGY Flight School pattern).
- [ ] **Optional Simplifications (awaiting approval):**
  - Consolidate/prune `scripts/gemini_proxy.js` vs `functions/theme-proxy/` (avoid maintaining two copies of the theme proxy).
  - Remove legacy `cloudbuild.yaml` & `.cloud-run/service.yaml` if GitHub Actions (`deploy-cloudrun.yml`) is the sole deploy path.
  - Archive or trim historical phase prompt/planning docs (`docs/prompts/`, `docs/architecture/phase4_*`, `docs/BATCH-API-LESSON-GENERATOR-PLAN.md`).
  - Consolidate `src/components/AppContent.jsx` (911 lines) into smaller focused modules (sidebar, progress hook, course map) when next touching UI features.

