import { app } from "./app";
app.listen(Number(process.env.PORT || 4100), "127.0.0.1", () =>
  console.log("FixtureForge API ready"),
);
