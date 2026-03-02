# Rockpool Bioblitz Docs

## How the app is used

- Users visit bioblitz.therockpoolproject.co.uk and login/register with their iNat account
- Users browse available events and opt to 'Join the game' for a particular event
- Users create a team and share their team code with others to also join
- On event day, users attend the event and start collecting observations when the Bioblitz begins. They submit their observations via the iNat app
- The Bioblitz web app syncs every minute with the iNat data and shows their user and team discoveries and scores.  They can also view other teams scores at the event.
- 4 days after the end of the Bioblitz event the final observation results are updated and the team and individual winners are identified. Only research grade quality observations are valid for final scores.  An email is sent to Rockpool with the competition information to use in their message to attendees and to award prizes.

## Organiser Dashboard

As well as the user based web app, there is also an organiser view which can be found at `/verify`.  The purpose of this view is to allow organisers/volunteers at the event to review the current observations found by attendees and apply gradings where required.  It also provides additional statistics about taxonomies found at the event.

## Development Breakdown

| Doc        | Purpose |
|-------------------|--------|
| [users](docs/users-and-auth.md) | Authentication and User Data |
| [events](docs/events.md)                     | Event membership |
| [teams](docs/teams.md)                       | Team metadata and members |
| [observations](docs/observations.md)         | Observations as identified on Inat including scoring |
| [stats](docs/stats.md)         | User, team and taxonomy scoring |
| [functions](docs/functions.md) | Firebase functions outline


## Deprecated Observation Creation

In v1 of this project the app was also going to handle the observation creation directly, avoiding the use of the iNat app at the events. 

However complexities around the detail of data and unknown cases, along with the iNaturalist Vision API response times, has meant this is currently disabled. If re-instated it would provide a working, if not 100% perfect, model for observation creation in the app.

To re-instate this area the Old Observation Button should be uncommented in the Observations view.