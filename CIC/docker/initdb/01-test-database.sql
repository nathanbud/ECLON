-- A second database for the server's automated tests (mvn test), so they never touch the real one. Runs once, when the volume is first made.
CREATE DATABASE cic_test OWNER cic;
