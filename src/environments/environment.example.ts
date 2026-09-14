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
      // Only the recorder of an observation may share it (client decision,
      // 2026-08-05).
      ownRecordsOnly: true,
      // Appended after the per-event tag. Stored without the leading "#".
      projectHashtag: 'TheRockPoolProject',
      // Same-origin shareImageProxy rewrite for static.inaturalist.org photos,
      // which send no CORS header and would taint the share canvas.
      imageProxyPath: '/share-photo',
    },
    ALLOWED_PHOTO_LICENSES: [
      'cc0', // public domain
      'cc-by', // attribution
      'cc-by-sa', // attribution + share-alike
      'cc-by-nd' // attribution + no-derivatives
    ],
  };