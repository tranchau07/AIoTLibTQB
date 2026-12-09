const appUser = process.env.MONGO_APP_USERNAME || '';
const appPass = process.env.MONGO_APP_PASSWORD || '';
const dbName = process.env.MONGO_INITDB_DATABASE || 'aiot_identity_db';

if (appUser && appPass && appUser !== process.env.MONGO_INITDB_ROOT_USERNAME) {
  const targetDb = db.getSiblingDB(dbName);
  const existing = targetDb.getUser(appUser);
  if (!existing) {
    targetDb.createUser({
      user: appUser,
      pwd: appPass,
      roles: [{ role: 'readWrite', db: dbName }]
    });
  } else {
    targetDb.updateUser(appUser, {
      pwd: appPass,
      roles: [{ role: 'readWrite', db: dbName }]
    });
  }
}
