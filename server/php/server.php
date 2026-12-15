<?php
// Front controller with:
//   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
//   GET  /api/migrations/{id}  status for the browser
//   POST /webhooks/migrata     signed webhook receiver
//
//   php -S 127.0.0.1:3000 server.php
//
// The same code fits a Laravel or Symfony controller: read the raw body with
// $request->getContent() before anything decodes it.
//
// IMPORTANT: in a real app, authenticate your own user on the /api routes and
// check that they may start a migration. This example leaves that out.
declare(strict_types=1);
require __DIR__ . '/Migrata.php';

function respond(int $status, string $json = ''): void
{
    http_response_code($status);
    if ($json !== '') {
        header('Content-Type: application/json');
        echo $json;
    }
}

$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';

if ($method === 'POST' && $path === '/webhooks/migrata') {
    $raw = (string) file_get_contents('php://input'); // verify the raw bytes, before any JSON parsing
    $ok = Migrata::verifySignature(
        $raw,
        $_SERVER['HTTP_X_MAILMIGRATA_TIMESTAMP'] ?? null,
        $_SERVER['HTTP_X_MAILMIGRATA_SIGNATURE'] ?? null,
        getenv('MIGRATA_WEBHOOK_SECRET') ?: '',
    );
    if (!$ok) {
        respond(401);
        return;
    }
    // Retries can repeat a delivery: store X-MailMigrata-Delivery in your database and skip
    // ids you have seen. PHP keeps no memory between requests, so this example does not.
    $event = json_decode($raw, true);
    error_log(sprintf('%s for %s: %s', $event['event'] ?? '?', $event['data']['id'] ?? '?', $event['data']['status'] ?? '?'));
    respond(200); // in production, queue the work and answer fast
    return;
}

try {
    $api = new Migrata();
    if ($method === 'POST' && $path === '/api/migrations') {
        $in = json_decode((string) file_get_contents('php://input'), true);
        $kind = is_array($in) ? ($in['kind'] ?? null) : null;
        if (!is_string($kind) || !isset(Migrata::KINDS[$kind]) || !is_array($in['request'] ?? null)) {
            respond(400, '{"code":"invalid_body","message":"kind must be mail, files, calendars or contacts."}');
            return;
        }
        [$status, $body] = $api->raw('POST', Migrata::KINDS[$kind][0], json_encode($in['request'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        respond($status, $body);
        return;
    }
    if ($method === 'GET' && preg_match('#^/api/migrations/([^/]+)$#', $path, $m)) {
        if (!preg_match('/^[A-Za-z0-9_-]{1,100}$/', $m[1])) {
            respond(400, '{"code":"invalid_id","message":"Bad id."}');
            return;
        }
        [$status, $body] = $api->raw('GET', '/v1/' . $m[1]);
        respond($status, $body);
        return;
    }
    respond(404, '{"code":"not_found"}');
} catch (RuntimeException $e) {
    error_log($e->getMessage());
    respond(502, '{"code":"upstream_error","message":"Could not reach the Migrata API."}');
}
