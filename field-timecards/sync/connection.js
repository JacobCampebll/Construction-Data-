// The one place the Viewpoint connection will be created.
//
// There is no connection yet, so this returns null and every sync reports
// "not set up". When access is granted, this returns an object with
//
//   fetchRecords(resource, params) -> Promise<object[]>
//
// as described in viewpoint.js. It reads its address and credentials from the server
// environment (Netlify environment variables), never from the repository or the browser.
// See docs/viewpoint-sync.md for the settings it will need.

export function loadViewpointClient(/* env = process.env */) {
  return null;
}
