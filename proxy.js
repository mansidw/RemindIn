// Where the RemindIn proxy Worker lives. It holds the Groq key and the Google
// client secret, so neither ships inside the extension. The Worker itself is not
// part of this repository: deploy your own and put its URL here, or leave the
// maintainer's URL to use the published extension as it is.
const REMINDIN_PROXY_BASE = "https://remindin-proxy.mansi-dwivedi.workers.dev";
