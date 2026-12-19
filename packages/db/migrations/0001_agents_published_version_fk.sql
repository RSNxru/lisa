-- FK circular agents → agent_versions, declarada aparte para evitar ciclos de tipos en Drizzle.
-- Garantiza que published_version_id pertenece al MISMO agente y workspace.
ALTER TABLE "agents"
  ADD CONSTRAINT "agents_published_version_fk"
  FOREIGN KEY ("workspace_id", "id", "published_version_id")
  REFERENCES "agent_versions" ("workspace_id", "agent_id", "id");
