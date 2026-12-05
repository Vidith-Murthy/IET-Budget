export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// The application sign-in page is local and accepts NITK username/password credentials.
export const startLogin = () => {
  if (window.location.pathname !== "/") window.location.assign("/");
};
