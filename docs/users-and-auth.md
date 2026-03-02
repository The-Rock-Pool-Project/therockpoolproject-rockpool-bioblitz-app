# Users and Auth

It is a requirement for users to onboard with INaturalist to ensure their finds are submitted to the international database and achieve the Bioblitz goals.  As such the app is designed to make use of the INaturalist account to avoid extra sign ups.

As well as being authenticated with INaturalist, the app also needs to be authenticated with Firebase in order to get access to the app specific data.  In order to combine these two platforms the app uses [Firebase Custom Token Authentication](https://firebase.google.com/docs/auth/web/custom-auth).

Here’s a step-by-step overview of how authentication works:

- **User signs in via iNaturalist OAuth**  
    - The user is redirected to iNaturalist and authorizes the app.
    - Upon successful authorization, the app receives an iNaturalist OAuth token and basic user data.

- **App requests a Firebase Custom Token**  
    - The app securely sends the iNaturalist OAuth token (and user data) to a backend Cloud Function.
    - The Cloud Function verifies the iNaturalist information and generates a Firebase Custom Auth Token containing the user's iNat ID and metadata.

- **Firebase sign-in with custom token**  
    - The app signs the user into Firebase Auth using the returned Custom Token. This step links the Firebase user account with the user's iNaturalist identity.

- **Profile and token storage**  
    - The app writes or updates the user's profile info and iNaturalist API tokens into the `userData/{userId}` document.
    - This ensures the user's iNat credentials are available for API requests and updates.

- **Ongoing token refresh**  
    - When an iNat API token or user info needs to be refreshed, the app uses the stored refresh token and repeats the secure custom token flow as needed.

This workflow ensures secure, seamless integration with iNaturalist while maintaining all application-specific data/privacy via Firebase.

**Path**: `userData/{userId}`  
**Document ID**: iNat user name (Firebase Auth UID).

Stores app-specific profile and iNaturalist API tokens.

| Field             | Type     | Description |
|-------------------|----------|-------------|
| `auth_token`      | string   | iNaturalist OAuth token (refresh) |
| `api_token`       | string   | iNaturalist API token (Bearer) |
| `token_timestamp` | Timestamp| When API token was set |
| `inat_user_id`    | number   | iNaturalist user ID |
| `email`           | string   | User email |
| `totalGames`      | number?  | Optional |
| `totalObservations` | number? | Optional |

---

## users

**Path**: `users/{userId}`  
**Document ID**: iNat user name (Firebase Auth UID).

Stores per-user connections: which event(s) and team(s) the user is in. Used for “current team” and “is user in a team for this event” checks.

| Field   | Type     | Description |
|---------|----------|-------------|
| `teams` | map      | `{ [eventId: string]: teamCode }` — event slug → team code |
