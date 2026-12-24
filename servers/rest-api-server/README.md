<h1 align="center">
    Entity Value Aggregate REST API Server
</h1>
<div align="center">
    <a href="https://spdx.org/licenses/MITNFA.html"><img src="https://img.shields.io/badge/License-MIT%20%2Bno--false--attribs-blue" /></a>
    <a href="https://github.com/twyr/entity-value-aggregate-server/src/main/CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/Contributor%20Covenant-v2.0%20adopted-ff69b4.svg" /></a>
</div>
<hr />

<div align="center">
    Code for a minimal node.js server - to be used as a boilerplate
</div>
<div align="center">
    Built as part of the <a href="https://github.com/twyr">Twyr</a> effort by <a href="https://github.com/twyr/">Vish Desai</a> and <a href="https://github.com/twyr/entity-value-aggregate-server/graphs/contributors">contributors</a>
</div>
<hr />

![Dependency Graph](./../../docs/rest-api-server/architecture.svg)

## REST error responses

The global REST error handler returns `application/problem+json`. Use `code` for
client logic, display `detail` to the user and include `requestId` in support
requests. The HTTP status matches `status` and `statusCode`. The `X-Request-Id`
header matches the body. `Content-Language` identifies the selected translation.
The short English `title` describes the problem type. Display the localized
message when giving users instructions.

### Migrating validation errors

On v1 and unversioned paths, use the native `fieldErrors` array. The legacy
`errors` field remains a JSON string containing only field names and messages,
and is omitted when there are no field errors. The v1 response for an unsupported
locale also retains the `error` alias.

On `/api/v2/` and higher version paths, `errors` is the native array and replaces
`fieldErrors`. This format does not enable additional routes. The server still
defaults to v1. Both formats retain `message` and `statusCode`. Existing endpoints
that return their own bodies, including session and OTP checks, keep those
endpoint-specific contracts.

A v1 response for a missing first name looks like this.

```json
{
	"type": "urn:twyr:error:input-validation-error",
	"title": "Unprocessable Content",
	"status": 422,
	"code": "INPUT_VALIDATION_ERROR",
	"detail": "Invalid input. Please check the submitted data and try again.",
	"message": "Invalid input. Please check the submitted data and try again.",
	"statusCode": 422,
	"requestId": "req-8f42a19c",
	"fieldErrors": [
		{
			"field": "data.attributes.first_name",
			"code": "FIRST_NAME",
			"message": "Enter your first name."
		}
	],
	"errors": "[{\"field\":\"data.attributes.first_name\",\"message\":\"Enter your first name.\"}]"
}
```

Clients supporting both versions can read the array directly.

```js
const issues =
	problem.fieldErrors ??
	(Array.isArray(problem.errors) ? problem.errors : []);
```

Use each issue's `field` path to locate the input and display the corresponding
`message`. The native array is empty when no individual field needs correction.

### Translation rollout

After the shared master and locale seeds, apply the user and administrator
message seeds in order (106, 107, 108, 109) and reload the server's translation
catalog. Reruns insert missing messages and preserve existing translations,
including customized wording. Review existing overrides separately when
adopting revised defaults. Run `npm run test:run` from this workspace to
check message coverage and both response formats.
