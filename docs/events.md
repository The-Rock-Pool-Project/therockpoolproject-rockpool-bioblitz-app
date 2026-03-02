# Events

In order to prevent duplication the events within the app are powered by the events defined on Webflow. Events are fetched via the Webflow API using a Firebase function.  Relevant Webflow event data is as follows:

| Field     | Type     | Description |
|-----------|----------|-------------|
| `slug`    | string | Event slug used as the event ID in app |
| `name`    | string | Event name |
| `project-id`    | string | The associated iNat project ID that observations will be stored against |
| `exact-time-the-blitz-game-will-start` | Timestamp / Date | The time the countdown clock should start (after onboarding) |
| `date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field` | Timestamp / Date | The event date |
| `this-is-not-a-bioblitz`    | Boolean | Whether the event is a Bioblitz, allows other events to be listed on site but not in the app |
| `test-event`    | Boolean | Whether this event is a test, should only be used for development purposes |

The purpose of the event collection in Firebase is to record and manage the users who have opted to join a Bioblitz event.  The email addresses of the registered users is also stored here for communication purposes at the end of the Bioblitz.

Event records are created the first time a user requests to join the event. Data for the event is generated based on the following Webflow properties:

**Document ID**: Webflow event **slug** (e.g. from `fieldData.slug`).
**Date**: Webflow event param `'date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'`

Stores which users are members of an event (by email and iNaturalist ID). Used to gate access and to drive sync/subscriptions.

| Field     | Type     | Description |
|-----------|----------|-------------|
| `date`    | Timestamp / Date | Event date |
| `members` | string[] | Emails of members |
| `inatIds` | number[] | iNaturalist user IDs of members (also Firebase auth ID) |

