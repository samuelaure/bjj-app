-- Dev only: a second database for the test suite, so running tests never wipes dev data.
CREATE DATABASE bjj_test OWNER bjj_owner;
GRANT CONNECT ON DATABASE bjj_test TO bjj_app;
