export const environment = {
    production: false,
    isFake: false,
    testPhoto: false,
    firebase: {
      apiKey: "",
      authDomain: "",
      projectId: "",
      storageBucket: "",
      messagingSenderId: "",
      appId: ""
    },
    inat: {
      auth_url: "https://www.inaturalist.org",
      api_url: "https://api.inaturalist.org/v1",
      app_id: "",
      redirect_uri: "http://localhost:8100/auth/success"
    },
    sharing: {
      // Only the recorder of an observation may share it. Client decision
      // 2026-08-05 — their photo, their licence. Flag rather than hard-coded
      // so widening it later is a config change, not a refactor.
      ownRecordsOnly: true,
      // Project-wide tag, appended after the per-event tag so shares stay
      // aggregatable across events. Stored without the leading "#".
      projectHashtag: 'TheRockPoolProject',
      // Same-origin path served by the shareImageProxy Hosting rewrite. Used
      // only for photos on static.inaturalist.org, which sends no CORS header
      // and would otherwise taint the share canvas.
      imageProxyPath: '/share-photo',
    },
    ALLOWED_PHOTO_LICENSES: [
      'cc0', // public domain
      'cc-by', // attribution
      'cc-by-sa', // attribution + share-alike
      'cc-by-nd' // attribution + no-derivatives
    ],
  };