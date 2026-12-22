# Alchemist-QA

A QA company for [Claude Code](https://claude.com/claude-code). Give it a work item and it decides what to test and how deeply, designs the tests, automates them, runs them, reports defects, and says whether the exit criteria are met.

Its methods follow the ISTQB syllabi. Its tools are open source only. It never edits your product code.

> **Status: phase 2.** The department has its six staff agents, twelve method skills from the CTFL syllabus, unit and component testing for React web and React Native, GitHub Issues intake, `/qa:onboard`, routing hints, and the `feature` pipeline, which hooks carry through unattended at autonomy L1. A person reviews everything before it leaves the project. End-to-end testing comes in phase 3. See the [roadmap](docs/roadmap.md), the [milestones](https://github.com/syedmuhdahmad/Alchemist-QA/milestones), and the [project board](https://github.com/users/syedmuhdahmad/projects/2).

## Install

```bash
claude plugin marketplace add syedmuhdahmad/Alchemist-QA
```

```bash
claude plugin install qa@alchemist-qa
```

Add the tool plugin for your stack, or both:

```bash
claude plugin install qa-web@alchemist-qa
```

```bash
claude plugin install qa-mobile@alchemist-qa
```

Then, in your project, run `/qa:onboard`. To take one GitHub issue through the department, start a session with the lead:

```bash
claude --agent qa:qa-lead
```

and ask it to test an issue, such as "take #12 through testing". With no tracker item, name a risk from the register or describe the request, such as "test risk R-product-1". `/qa:about` lists everything the installed version can do.

In a project with `qa/profile.yaml`, a hook adds a routing hint to each prompt that matches a route in [`plugins/qa/routing.yaml`](plugins/qa/routing.yaml), such as "Write test cases for the promo code field" going to the test analyst. It matches keywords in plain code, never calls a model, and only advises: the agent still decides.

With `autonomy: L1` in `qa/profile.yaml`, the lead carries a work item through the `feature` pipeline on its own. Hooks check each stage's files and stop after three tries at one stage. At `L0`, the default, the lead runs one step per request.

Analysis resumes at the first unfinished step. The lead sees up to five missing tests in risk order, and the pipeline checks every case after the parallel engineers return. A specialist can be sent back twice for missing files they own. The read-only reviewer returns findings directly to the lead, who records the outcome.

| Plugin | What it adds |
| --- | --- |
| `qa` | The agents `qa-lead`, `test-analyst`, `automation-engineer`, `failure-triager`, `test-reviewer`, and `test-manager`. The method skills `test-basis-review`, `risk-analysis`, `acceptance-criteria`, `test-design-blackbox`, `test-design-whitebox`, `exploratory-testing`, `test-planning`, `regression-selection`, `failure-triage`, `defect-reporting`, `test-reporting`, and `traceability`. `intake-github`, `intake-manual` (a risk from the register or a request typed in chat, when no tracker holds the item), `routing` with its prompt hook, `/qa:onboard`, and `/qa:about`. |
| `qa-web` | `vitest`: unit and component tests for React web with Vitest and Testing Library. |
| `qa-mobile` | `jest-native`: unit and component tests for bare React Native with Jest and React Native Testing Library. |

## Scorecard

How the department does on the benchmark product, measured unattended:

<!-- generated:scorecard:start -->
| App | Model | Runs | Unit-level detection | Detection | False-defect rate | Mutation score | Flaky failures | Cost per run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| mobile | claude-opus-5-5 | 2 | 100% | 95% | 14% | 77% | 0 | $10.52 |
| web | claude-opus-5-5 | 2 | 100% | 100% | 23% | 79% | 0 | $6.36 |

Routing: 63 of 63 golden prompts by the plain-code matcher, and 17 of 17 cases by Claude with the hint.

Every run, and how each figure is measured: [docs/scorecard.md](docs/scorecard.md).
<!-- generated:scorecard:end -->

What a run costs: a benchmark run, which brings a whole requirements document in as one work item, cost $6 to $14 of Claude usage and took 30 to 90 minutes. A single issue costs less. Each test plan estimates its own run, in `estimate_agent_minutes` and `estimate_agent_usd`.

## How it is built

| Idea | What it means |
| --- | --- |
| Three layers of knowledge | **Method** skills say how a tester thinks. **Tool** skills say how to do it in one stack. **Domain** packs say what matters in one industry. A method skill never names a tool. |
| Few agents, many skills | Six core roles (lead, analyst, automation engineer, triager, reviewer, manager). Knowledge lives in skills, not in agents. |
| Hooks orchestrate | Hooks move work between agents and check each stage's exit criteria. They are not a restriction layer. |
| Files are the interface | Agents hand work over through a `qa/` folder: risks, cases, defects, reports, and a trace from work item to test result. |
| Autonomy is earned | Five levels, each unlocked by measured results on the benchmark apps. A person makes the release decision at every level. |

First stack: React on the web, and React Native on Android and iOS, phones and tablets. Work items come from GitHub Issues, Azure DevOps, or Jira Cloud.

## Repository layout

```text
.claude-plugin/marketplace.json   the marketplace
plugins/qa/                       the core plugin: agents, method skills, intake, schemas
plugins/qa-web/  plugins/qa-mobile/   tool skills for React web and React Native
tools/lint-skills/                checks every skill and agent against docs/authoring.md
tools/validate-testware/          checks testware files against plugins/qa/schemas
evals/apps/                       benchmark web app, mobile app, and API, with seeded defects
evals/answer-keys/                the seeded defects, and tests that prove each one is present
evals/integration/                eval cases that need more than one plugin
evals/spikes/                     measured experiments behind tool choices
docs/                             roadmap, authoring standard, platform verification
```

## Develop

Needs Node 22.18 or later.

```bash
npm ci
```

```bash
npm run check
```

`npm run check` runs the tests, the skill linter, the testware validator, and the Markdown linter. After changing `plugins/qa/routing.yaml` or `tools/routing/golden.yaml`, run `node tools/routing/build.mjs`: it regenerates the routing skill's tables, the hook's `routing.json`, and the routing evals, and the tests fail until you do. The golden set must route at least 95% of its prompts as expected. To check how Claude itself routes, run the routing evals locally, at about $0.30 a case:

```bash
node tools/eval-headless/cli.mjs plugins/qa --case routing- --no-baseline
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence and acknowledgement

[Apache-2.0](LICENSE). See [NOTICE](NOTICE).

The test methods follow the structure of syllabi published by the International Software Testing Qualifications Board (ISTQB), the source and copyright owner of those syllabi. Skills cite the section they follow and are written in this project's own words. ISTQB is a registered trademark of the International Software Testing Qualifications Board. Alchemist-QA is not affiliated with or endorsed by ISTQB and certifies nothing.
