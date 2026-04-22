Story 1.6 — Integrate Sentry error monitoring

Source: 14-phase1-estimate.html → Should Have → Row 2: "Error monitoring. Sentry free tier for field diagnostics"
Feature: Production Hardening
Tier: Should
Estimate: 2h
Depends on: None
Blocks: None

User story
As the developer, I want unhandled errors from the field automatically reported to Sentry, so that I can diagnose issues without asking volunteers to screenshot their screens.

Description
Greenfield integration. No error reporting exists today. Wire Sentry's Angular SDK into the app with PII redaction and release tagging.

Technical notes:

    Install @sentry/angular.
    Initialise in src/main.ts before bootstrapApplication(...):

    Sentry.init({
      dsn: environment.sentry.dsn,
      environment: environment.name,
      release: `rockpool-app@${environment.version}`,
      tracesSampleRate: 0.1,
      beforeSend(event) {
        // redact email, postcode, first/last name from user context and breadcrumbs
        return event;
      },
    });

    Register Sentry's error handler in app.config.ts providers: { provide: ErrorHandler, useValue: Sentry.createErrorHandler() }.
    Add DSN to environment.ts, environment.staging.ts, environment.prod.ts (dev DSN blank to disable in local dev).
    Release tagging: read version from package.json via the build (add a DefinePlugin or write a generated environment.version.ts).
    Verify no PII leaks: add beforeSend to strip email, postcode, firstName, lastName from any captured context.

Acceptance criteria

    Given the staging build, when I force an uncaught error (e.g., append throw new Error('sentry-test') to a button click), then the error appears in the Sentry dashboard within 30 seconds with correct environment and release tags.
    Given a captured event, when I inspect it in Sentry, then it does not contain any user email, postcode, or legal name.
    Given local dev (DSN blank), when the app runs, then no events are sent to Sentry.
    Given the Sentry dashboard, when I filter by release, then events are correctly grouped by the version string.
    Given the production build, when I inspect the bundle, then the Sentry DSN is present but the init runs only in production.

Out of scope

    Performance monitoring beyond the default tracesSampleRate: 0.1.
    Sourcemap upload to Sentry (nice-to-have; separate ticket if needed).
1
