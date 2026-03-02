export const environment = {
    production: false,
    isFake: false,
    testPhoto: false,
    dummyEvent: {
      id: 1234,
      fieldData: {
        name: 'Test event',
        slug: 'bioblitz-test-event',
        location: 'Somewhere',
        'date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field': new Date(),
        'exact-time-the-blitz-game-will-start': '2025-07-15T13:00:00Z' // Used for bioblitz timer testing
      }
    },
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
    rapidapi: {
      vision_api_url: "https://visionapi.p.rapidapi.com/v1/rapidapi/score_image",
      api_key: ""
    },
    ALLOWED_PHOTO_LICENSES: [
      'cc0', // public domain
      'cc-by', // attribution
      'cc-by-sa', // attribution + share-alike
      'cc-by-nd' // attribution + no-derivatives
    ],
  };