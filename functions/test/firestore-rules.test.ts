import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  Timestamp,
} from "firebase/firestore";
import * as fs from "fs";
import * as path from "path";

const PROJECT_ID = "rockpool-rules-test";

let testEnv: RulesTestEnvironment;

const UID_A = "userA";
const UID_B = "userB";
const INAT_A = 1001;
const INAT_B = 2002;
const EMAIL_A = "a@example.com";
const EMAIL_B = "b@example.com";

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(
        path.resolve(__dirname, "../../firestore.rules"),
        "utf8"
      ),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

after(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "userData", UID_A), {
      auth_token: "at-a",
      api_token: "api-a",
      inat_user_id: INAT_A,
      token_timestamp: Timestamp.now(),
      email: EMAIL_A,
    });
    await setDoc(doc(db, "userData", UID_B), {
      auth_token: "at-b",
      api_token: "api-b",
      inat_user_id: INAT_B,
      token_timestamp: Timestamp.now(),
      email: EMAIL_B,
    });
  });
});

function authed(uid: string) {
  return testEnv.authenticatedContext(uid).firestore();
}

function unauthed() {
  return testEnv.unauthenticatedContext().firestore();
}

describe("userData", () => {
  it("denies unauthenticated read", async () => {
    await assertFails(getDoc(doc(unauthed(), "userData", UID_A)));
  });

  it("allows owner read", async () => {
    await assertSucceeds(getDoc(doc(authed(UID_A), "userData", UID_A)));
  });

  it("denies write to another user's userData", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "userData", UID_B), {
        auth_token: "x",
        api_token: "y",
        inat_user_id: 1,
        token_timestamp: Timestamp.now(),
        email: "x@x",
      })
    );
  });

  it("denies userData create with extra field", async () => {
    await testEnv.clearFirestore();
    await assertFails(
      setDoc(doc(authed(UID_A), "userData", UID_A), {
        auth_token: "a",
        api_token: "b",
        inat_user_id: 1,
        token_timestamp: Timestamp.now(),
        email: "x@x",
        rogueField: "evil",
      })
    );
  });
});

describe("users", () => {
  it("denies write to another user's users doc", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "users", UID_B), { teams: {} })
    );
  });

  it("allows owner write with valid shape", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "users", UID_A), {
        teams: { evt1: "TEAMX" },
      })
    );
  });

  it("denies owner write with unexpected field", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "users", UID_A), {
        teams: {},
        admin: true,
      })
    );
  });
});

describe("observations", () => {
  function validObs(userId: string, id = 42) {
    return {
      id,
      userId,
      taxonId: 999,
      scientificName: "Homo sapiens",
      name: "Human",
      score: 10,
      actualScore: null,
      imageUrl: null,
      taxonImg: null,
      timestamp: Timestamp.now(),
      eventId: "evt1",
      teamId: "TEAMA",
    };
  }

  it("denies unauthenticated read", async () => {
    await assertFails(getDoc(doc(unauthed(), "observations", "1")));
  });

  it("allows owner to create a valid observation", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "observations", "42"), validObs(UID_A))
    );
  });

  it("denies create when userId does not match auth.uid", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "observations", "42"), validObs(UID_B))
    );
  });

  it("denies create with an extra/unknown field", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "observations", "42"), {
        ...validObs(UID_A),
        evilField: "x",
      })
    );
  });

  it("denies create when required field missing", async () => {
    const { taxonId, ...rest } = validObs(UID_A);
    await assertFails(
      setDoc(doc(authed(UID_A), "observations", "42"), rest as any)
    );
  });

  it("denies one user squatting another user's observationId", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "observations", "42"),
        validObs(UID_B)
      );
    });
    await assertFails(
      setDoc(doc(authed(UID_A), "observations", "42"), validObs(UID_A))
    );
  });

  it("denies update that changes userId", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "observations", "42"),
        validObs(UID_A)
      );
    });
    await assertFails(
      updateDoc(doc(authed(UID_A), "observations", "42"), { userId: UID_B })
    );
  });
});

describe("teams", () => {
  function validTeam(creatorUid: string, inatId: number, code = "TEAMA") {
    return {
      teamName: "Rockpoolers",
      creator: creatorUid,
      members: [creatorUid],
      inatUsers: [inatId],
      createdAt: new Date().toISOString(),
      eventId: "evt1",
      projectId: null,
    };
  }

  it("allows creator to create a team with matching inatId", async () => {
    await assertSucceeds(
      setDoc(
        doc(authed(UID_A), "teams", "TEAMA"),
        validTeam(UID_A, INAT_A)
      )
    );
  });

  it("denies team create when creator != auth.uid", async () => {
    await assertFails(
      setDoc(
        doc(authed(UID_A), "teams", "TEAMA"),
        validTeam(UID_B, INAT_B)
      )
    );
  });

  it("denies team create when inatUsers[0] does not match userData.inat_user_id", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "teams", "TEAMA"), {
        ...validTeam(UID_A, INAT_A),
        inatUsers: [99999],
      })
    );
  });

  it("allows a new user to append self to members (arrayUnion join)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "teams", "TEAMA"),
        validTeam(UID_A, INAT_A)
      );
    });
    await assertSucceeds(
      updateDoc(doc(authed(UID_B), "teams", "TEAMA"), {
        members: [UID_A, UID_B],
        inatUsers: [INAT_A, INAT_B],
      })
    );
  });

  it("denies join that also mutates creator", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "teams", "TEAMA"),
        validTeam(UID_A, INAT_A)
      );
    });
    await assertFails(
      updateDoc(doc(authed(UID_B), "teams", "TEAMA"), {
        creator: UID_B,
        members: [UID_A, UID_B],
        inatUsers: [INAT_A, INAT_B],
      })
    );
  });

  it("allows a user to remove themselves from members", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "teams", "TEAMA"), {
        ...validTeam(UID_A, INAT_A),
        members: [UID_A, UID_B],
        inatUsers: [INAT_A, INAT_B],
      });
    });
    await assertSucceeds(
      updateDoc(doc(authed(UID_B), "teams", "TEAMA"), {
        members: [UID_A],
        inatUsers: [INAT_A],
      })
    );
  });

  it("denies one user removing someone else from members", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "teams", "TEAMA"), {
        ...validTeam(UID_A, INAT_A),
        members: [UID_A, UID_B],
        inatUsers: [INAT_A, INAT_B],
      });
    });
    await assertFails(
      updateDoc(doc(authed(UID_B), "teams", "TEAMA"), {
        members: [UID_B],
        inatUsers: [INAT_B],
      })
    );
  });
});

describe("events", () => {
  it("allows first user to create event doc with own email+inatId", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
      })
    );
  });

  it("denies event create where members does not contain own email", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_B],
        inatIds: [INAT_B],
      })
    );
  });

  it("denies event update that changes date", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
      });
    });
    await assertFails(
      updateDoc(doc(authed(UID_B), "events", "rockpool-event"), {
        date: "2026-06-01",
        members: [EMAIL_A, EMAIL_B],
        inatIds: [INAT_A, INAT_B],
      })
    );
  });

  it("allows user to append own email+inatId to event members", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
      });
    });
    await assertSucceeds(
      updateDoc(doc(authed(UID_B), "events", "rockpool-event"), {
        members: [EMAIL_A, EMAIL_B],
        inatIds: [INAT_A, INAT_B],
      })
    );
  });

  it("denies user appending someone else's email to event", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
      });
    });
    await assertFails(
      updateDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        members: [EMAIL_A, "stranger@example.com"],
        inatIds: [INAT_A, 77777],
      })
    );
  });

  const participant = (email: string, childrenCount: number) => ({
    email,
    childrenCount,
    joinedAt: Timestamp.now(),
  });

  async function seedEventWithA() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
        participants: { [UID_A]: participant(EMAIL_A, 0) },
      });
    });
  }

  it("allows create with the creator's own participant entry", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
        participants: { [UID_A]: participant(EMAIL_A, 2) },
      })
    );
  });

  it("denies create with a participant entry for another user", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
        participants: { [UID_B]: participant(EMAIL_B, 0) },
      })
    );
  });

  it("denies create when childrenCount is out of the 0-20 range", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
        participants: { [UID_A]: participant(EMAIL_A, 21) },
      })
    );
    await testEnv.clearFirestore();
    await assertFails(
      setDoc(doc(authed(UID_A), "events", "rockpool-event"), {
        date: "2026-05-01",
        members: [EMAIL_A],
        inatIds: [INAT_A],
        participants: { [UID_A]: participant(EMAIL_A, -1) },
      })
    );
  });

  it("allows a user to append self with their own participant entry", async () => {
    await seedEventWithA();
    await assertSucceeds(
      updateDoc(doc(authed(UID_B), "events", "rockpool-event"), {
        members: [EMAIL_A, EMAIL_B],
        inatIds: [INAT_A, INAT_B],
        [`participants.${UID_B}`]: participant(EMAIL_B, 3),
      })
    );
  });

  it("denies a user writing another user's participant entry", async () => {
    await seedEventWithA();
    await assertFails(
      updateDoc(doc(authed(UID_B), "events", "rockpool-event"), {
        members: [EMAIL_A, EMAIL_B],
        inatIds: [INAT_A, INAT_B],
        [`participants.${UID_A}`]: participant(EMAIL_A, 9),
      })
    );
  });

  it("denies a join whose participant childrenCount exceeds 20", async () => {
    await seedEventWithA();
    await assertFails(
      updateDoc(doc(authed(UID_B), "events", "rockpool-event"), {
        members: [EMAIL_A, EMAIL_B],
        inatIds: [INAT_A, INAT_B],
        [`participants.${UID_B}`]: participant(EMAIL_B, 21),
      })
    );
  });
});

describe("userStats / teamStats / taxonomyStats", () => {
  it("allows owner to create userStats with zero scores", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "userStats", `evt1_${UID_A}`), {
        userId: UID_A,
        eventId: "evt1",
        observationCount: 0,
        potentialScore: 0,
        actualScore: 0,
        createdAt: new Date(),
      })
    );
  });

  it("denies userStats create with non-zero score", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "userStats", `evt1_${UID_A}`), {
        userId: UID_A,
        eventId: "evt1",
        observationCount: 0,
        potentialScore: 500,
        actualScore: 0,
        createdAt: new Date(),
      })
    );
  });

  it("denies client update on userStats", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), "userStats", `evt1_${UID_A}`),
        {
          userId: UID_A,
          eventId: "evt1",
          observationCount: 0,
          potentialScore: 0,
          actualScore: 0,
          createdAt: new Date(),
        }
      );
    });
    await assertFails(
      updateDoc(doc(authed(UID_A), "userStats", `evt1_${UID_A}`), {
        potentialScore: 9999,
      })
    );
  });

  it("allows team creator to create teamStats with zero scores", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "teams", "TEAMA"), {
        teamName: "Rockpoolers",
        creator: UID_A,
        members: [UID_A],
        inatUsers: [INAT_A],
        createdAt: new Date().toISOString(),
        eventId: "evt1",
        projectId: null,
      });
    });
    await assertSucceeds(
      addDoc(collection(authed(UID_A), "teamStats"), {
        teamId: "TEAMA",
        eventId: "evt1",
        observationCount: 0,
        potentialScore: 0,
        actualScore: 0,
        createdAt: new Date(),
      })
    );
  });

  it("denies teamStats create when caller is not team creator", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "teams", "TEAMA"), {
        teamName: "Rockpoolers",
        creator: UID_A,
        members: [UID_A],
        inatUsers: [INAT_A],
        createdAt: new Date().toISOString(),
        eventId: "evt1",
        projectId: null,
      });
    });
    await assertFails(
      addDoc(collection(authed(UID_B), "teamStats"), {
        teamId: "TEAMA",
        eventId: "evt1",
        observationCount: 0,
        potentialScore: 0,
        actualScore: 0,
        createdAt: new Date(),
      })
    );
  });

  it("denies client write to taxonomyStats", async () => {
    await assertFails(
      addDoc(collection(authed(UID_A), "taxonomyStats"), {
        eventId: "evt1",
        taxonId: 999,
        commonName: "Human",
        latinName: "Homo sapiens",
        imageUrl: null,
        count: 1,
        score: 10,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );
  });
});

describe("members", () => {
  const memberDoc = (overrides: Record<string, unknown> = {}) => ({
    firstName: "Ada",
    lastName: "Lovelace",
    email: EMAIL_A,
    postcode: "EX1 1AA",
    hub: "cornwall",
    tncsAcceptedAt: Timestamp.now(),
    createdAt: Timestamp.now(),
    inatUserId: INAT_A,
    ...overrides,
  });

  it("allows owner to create their own member doc", async () => {
    await assertSucceeds(
      setDoc(doc(authed(UID_A), "members", UID_A), memberDoc())
    );
  });

  it("denies create on another user's member doc", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "members", UID_B), memberDoc({ email: EMAIL_B, inatUserId: INAT_B }))
    );
  });

  it("denies create with missing required field", async () => {
    const partial = memberDoc();
    delete (partial as Record<string, unknown>).postcode;
    await assertFails(
      setDoc(doc(authed(UID_A), "members", UID_A), partial)
    );
  });

  it("denies create with extra field", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "members", UID_A), memberDoc({ extra: "nope" }))
    );
  });

  it("allows owner to read their own member doc", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "members", UID_A), memberDoc());
    });
    await assertSucceeds(getDoc(doc(authed(UID_A), "members", UID_A)));
  });

  it("denies read of another user's member doc", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "members", UID_B), memberDoc({ email: EMAIL_B, inatUserId: INAT_B }));
    });
    await assertFails(getDoc(doc(authed(UID_A), "members", UID_B)));
  });

  it("denies update from owner (immutable from client)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "members", UID_A), memberDoc());
    });
    await assertFails(
      updateDoc(doc(authed(UID_A), "members", UID_A), { firstName: "Grace" })
    );
  });

  it("denies delete from owner", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "members", UID_A), memberDoc());
    });
    await assertFails(deleteDoc(doc(authed(UID_A), "members", UID_A)));
  });
});

describe("hubs", () => {
  it("allows authed read", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "hubs", "cornwall"), {
        name: "Cornwall",
        displayOrder: 10,
        active: true,
      });
    });
    await assertSucceeds(getDoc(doc(authed(UID_A), "hubs", "cornwall")));
  });

  it("denies unauthed read", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "hubs", "cornwall"), { name: "Cornwall" });
    });
    await assertFails(getDoc(doc(unauthed(), "hubs", "cornwall")));
  });

  it("denies any client write", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "hubs", "new-hub"), { name: "New", displayOrder: 1 })
    );
  });
});

describe("default deny", () => {
  it("denies read on an unknown collection", async () => {
    await assertFails(getDoc(doc(authed(UID_A), "unknown", "x")));
  });

  it("denies write on an unknown collection", async () => {
    await assertFails(
      setDoc(doc(authed(UID_A), "unknown", "x"), { foo: 1 })
    );
  });
});
