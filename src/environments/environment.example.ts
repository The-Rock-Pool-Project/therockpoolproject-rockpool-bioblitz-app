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
    ALLOWED_PHOTO_LICENSES: [
      'cc0', // public domain
      'cc-by', // attribution
      'cc-by-sa', // attribution + share-alike
      'cc-by-nd' // attribution + no-derivatives
    ],
  };