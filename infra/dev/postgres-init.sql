-- Base de datos aislada para tests de integración/E2E (nunca apunta a producción).
CREATE DATABASE lisa_test OWNER lisa;
\connect lisa_dev
CREATE EXTENSION IF NOT EXISTS vector;
\connect lisa_test
CREATE EXTENSION IF NOT EXISTS vector;
