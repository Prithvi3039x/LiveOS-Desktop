# Figma Design Alignment & User Flows

LiveOS's interface implements the GitHub-Dark surface system defined in the project Figma file (`#0D1117` canvas, `#161B22` elevated cards, `#30363D` hairline borders, semantic accent tokens `#58A6FF`, `#3FB950`, `#D29922`, `#F85149`, and `#BC8CFF`).

## Figma Frame-to-Component Mapping

| Figma Frame (`Page 1`)                            | React Component(s)                                                                           | Core Interactive Elements                                                                                                                                     |
| :------------------------------------------------ | :------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Onboarding 1 (`2:2`) & Data Location (`2:6`)**  | `OnboardingFlow.tsx`                                                                         | 4-step transparency wizard (`What LiveOS sees`, `What LiveOS never sees`, `Where your data lives`, `Device permissions`)                                      |
| **Dashboard (`2:10`)**                            | `ActivityPanel.tsx`, `TopBar.tsx`, `Sidebar.tsx`                                             | Live active-window banner, 4 KPI tiles, drag/wheel/button-scrollable pill timeline, Session Explanation inspector, Grouped Work Blocks, Guided Next Step card |
| **Task-Match Proposal (`2:13`)**                  | `ActivityPanel.tsx`, `GeminiSection.tsx`                                                     | _LiveOS noticed something_ confidence cards (`Yes, link` / `Dismiss`) never auto-editing goals                                                                |
| **Focus Mode (`2:15`)**                           | `FocusBanner.tsx`, `ActivityPanel.tsx`, `FloatingWidget.tsx`                                 | Active goal timer, drift counter, threshold configuration, and `End Focus` reset                                                                              |
| **Privacy Ledger (`2:17`)**                       | `GeminiSection.tsx`                                                                          | Auditable table (`When`, `Type / Model`, expandable `View payload`, `Withheld`, `Status`) + JSON export & Clear Log                                           |
| **Goals & Plan (`2:20`)**                         | `GoalsSection.tsx`, `TaskBreakdownSection.tsx`, `GuidedPlanWizard.tsx`, `PlannerSection.tsx` | Goal effort bars, 4-step Guided Coach wizard, step checklist, and Focus block execution                                                                       |
| **Weekly Review (`2:23`)**                        | `GeminiSection.tsx`                                                                          | _Energy Reality Check_ comparing declared Morning/Afternoon/Night focus vs tracked minutes                                                                    |
| **Settings (`2:26`) & Local Mode Badge (`2:29`)** | `GeminiSection.tsx`, `TopBar.tsx`                                                            | Hybrid vs Strict Local switch, 8 permission switches (`4 Device` + `4 Cloud`), `safeStorage` key override                                                     |
| **Component Library (`2:31`)**                    | `FigmaPrimitives.tsx`, `categoryTheme.ts`, `ui.ts`                                           | `ModelBadge` (`RULE`, `CACHE`, `NANO`, `FLASH`, `USER`), `CategoryPill`, `TimelineBlock`, `ProgressBar`                                                       |

## Floating AssistiveTouch Orb (`FloatingWidget.tsx`)

- Compact `56 × 56 px` movable orb rendered inside a transparent frameless window (`68 × 68 px` collapsed, `356 × 296 px` expanded).
- Drag threshold (`> 4 px` pointer delta) moves and clamps bounds inside display `workArea`; clicking toggles the `NOW ACTIVE` view card with `Open App →`.
