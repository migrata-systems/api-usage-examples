<?php
// Validate, create and follow one migration.
//   MIGRATA_API_KEY=... php quickstart.php mail ../../requests/mail-imap.json
declare(strict_types=1);
require __DIR__ . '/Migrata.php';

[$_, $kind, $file] = $argv + [null, null, null];
if (!isset(Migrata::KINDS[$kind]) || !$file) {
    fwrite(STDERR, "Usage: php quickstart.php <mail|files|calendars|contacts> <request.json>\n");
    exit(2);
}
$request = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
$api = new Migrata();

// 1. Pre-flight. Wrong credentials are the most common reason a job fails.
$check = $api->validate($kind, $request);
foreach (['source', 'destination'] as $side) {
    if (!empty($check[$side])) {
        $r = $check[$side];
        $state = !empty($r['verified']) ? 'OK' : 'FAILED (' . ($r['failureReason'] ?? '') . ')';
        echo "{$side}: {$state} " . ($r['message'] ?? '') . "\n";
    }
}

// 2. Create the job.
$job = $api->create($kind, $request);
echo "Created {$job['id']} ({$job['status']})\n";

// 3. OAuth accounts must consent in a browser. Never send the API key on these links.
if ($job['status'] === 'awaiting_authorization') {
    foreach (['source', 'destination'] as $side) {
        if (!empty($job["{$side}AuthorizationUrl"])) {
            echo "Open to authorize the {$side}: " . $job["{$side}AuthorizationUrl"] . "\n";
        }
    }
}

// 4. Poll (or use webhooks instead, see server.php).
$interval = (float) (getenv('POLL_SECONDS') ?: 10);
while (!in_array($job['status'], Migrata::TERMINAL, true)) {
    usleep((int) ($interval * 1_000_000));
    $job = $api->get($job['id']);
    $progress = !empty($job['totalMessages']) ? " {$job['messagesCopied']}/{$job['totalMessages']}" : '';
    echo gmdate('Y-m-d\TH:i:s\Z') . " {$job['status']}{$progress}\n";
}
echo $job['status'] === 'Completed' ? "Done.\n" : "Ended: {$job['status']} " . ($job['error'] ?? '') . "\n";
