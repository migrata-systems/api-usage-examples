<?php
// A small Migrata Systems API client for PHP 8.1+ (needs the curl extension).
// Keep the API key on the server. Never ship it to a browser or mobile app.
declare(strict_types=1);

final class MigrataException extends RuntimeException
{
    public function __construct(public readonly int $status, public readonly ?array $body)
    {
        parent::__construct("Migrata API {$status}: " . ($body['message'] ?? $body['code'] ?? 'request failed'));
    }
}

final class Migrata
{
    /** kind => [create path, validate path] */
    public const KINDS = [
        'mail' => ['/v1', '/v1/validate-credentials'],
        'files' => ['/v1/files', '/v1/files/validate'],
        'calendars' => ['/v1/calendars', '/v1/calendars/validate'],
        'contacts' => ['/v1/contacts', '/v1/contacts/validate'],
    ];

    /** Statuses after which a job will not change again. */
    public const TERMINAL = ['Completed', 'CompletedWithErrors', 'Failed', 'Cancelled'];

    private string $base;
    private string $key;

    public function __construct(?string $key = null, ?string $base = null)
    {
        $this->key = $key ?? (getenv('MIGRATA_API_KEY') ?: '');
        if ($this->key === '') {
            throw new RuntimeException('Set MIGRATA_API_KEY.');
        }
        $this->base = rtrim($base ?? (getenv('MIGRATA_API_BASE') ?: 'https://api.migrata.systems'), '/');
    }

    /** One request. Returns [status, raw body] and never throws on an HTTP error. */
    public function raw(string $method, string $path, ?string $json = null): array
    {
        $ch = curl_init($this->base . $path);
        $headers = ['X-Api-Key: ' . $this->key, 'Accept: application/json'];
        if ($json !== null) {
            $headers[] = 'Content-Type: application/json';
            curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
        }
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
        ]);
        $body = curl_exec($ch);
        if ($body === false) {
            $error = curl_error($ch);
            curl_close($ch);
            throw new RuntimeException("Could not reach the Migrata API: {$error}");
        }
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return [$status, (string) $body];
    }

    /** Retries 429 and 5xx with exponential backoff, throws MigrataException on other errors. */
    public function call(string $method, string $path, ?array $body = null): array
    {
        $json = $body === null ? null : json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        for ($attempt = 0; ; $attempt++) {
            [$status, $raw] = $this->raw($method, $path, $json);
            $data = $raw === '' ? [] : json_decode($raw, true);
            if ($status < 400) {
                return is_array($data) ? $data : [];
            }
            if (($status === 429 || $status >= 500) && $attempt < 4) {
                sleep(2 ** $attempt);
                continue;
            }
            throw new MigrataException($status, is_array($data) ? $data : null);
        }
    }

    public function validate(string $kind, array $request): array
    {
        return $this->call('POST', self::KINDS[$kind][1], array_intersect_key($request, ['source' => 1, 'destination' => 1]));
    }

    public function create(string $kind, array $request): array
    {
        return $this->call('POST', self::KINDS[$kind][0], $request);
    }

    public function get(string $id): array
    {
        return $this->call('GET', '/v1/' . rawurlencode($id));
    }

    public function getBulk(string $id): array
    {
        return $this->call('GET', '/v1/bulk-migrations/' . rawurlencode($id));
    }

    /** X-MailMigrata-Signature is sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")). */
    public static function verifySignature(string $rawBody, ?string $timestamp, ?string $signature, string $secret, ?int $now = null): bool
    {
        if ($secret === '' || !$timestamp || !$signature || !ctype_digit($timestamp)) {
            return false;
        }
        if (abs(($now ?? time()) - (int) $timestamp) > 300) { // 5 minute window
            return false;
        }
        $expected = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $rawBody, $secret);
        return hash_equals($expected, $signature);
    }
}
