// Everything the website may do with accounts. Nothing else in backend/ is meant for it.

export { config as checkSettings, demoSignInAllowed } from "../config";
export { personCheckSiteKey } from "../security/person-check";
export type { Browser, BrowserCookie } from "./browser";
export { handleAuthRequest } from "./http";
export { changePassword, register, requestPasswordReset, resetPassword, signIn } from "./passwords";
export {
  addAddress,
  addressesOf,
  anonymisePerson,
  changeRole,
  deleteAddress,
  findPerson,
  listAdminIds,
  listPeople,
  restrictPosting,
  updateProfile,
  type Person,
} from "./people";
export { signedInPerson, signInAsSample, signOut, signOutEverywhere, type SignedInPerson } from "./sessions";
export {
  confirmAppSetup,
  finishSignIn,
  newRecoveryCodes,
  removePasskey,
  startAppSetup,
  turnOffApp,
  twoStepStatus,
  type AppSetup,
  type TwoStepStatus,
} from "./two-step";
