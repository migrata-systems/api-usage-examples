# A small Migrata Systems API client for Ruby 3.0+ (standard library only).
# Keep the API key on the server. Never ship it to a browser or mobile app.
require "json"
require "net/http"
require "openssl"
require "uri"

module Migrata
  # kind => [create path, validate path]
  KINDS = {
    "mail" => ["/v1", "/v1/validate-credentials"],
    "files" => ["/v1/files", "/v1/files/validate"],
    "calendars" => ["/v1/calendars", "/v1/calendars/validate"],
    "contacts" => ["/v1/contacts", "/v1/contacts/validate"]
  }.freeze

  # Statuses after which a job will not change again.
  TERMINAL = %w[Completed CompletedWithErrors Failed Cancelled].freeze

  class Error < StandardError
    attr_reader :status, :body

    def initialize(status, body)
      @status = status
      @body = body # {"code", "message", "details"} when the API sends one
      super("Migrata API #{status}: #{body.is_a?(Hash) ? (body['message'] || body['code']) : 'request failed'}")
    end
  end

  class Client
    def initialize(api_key: ENV["MIGRATA_API_KEY"], base: ENV.fetch("MIGRATA_API_BASE", "https://api.migrata.systems"))
      raise ArgumentError, "Set MIGRATA_API_KEY." if api_key.nil? || api_key.empty?

      @key = api_key
      @base = URI(base.chomp("/"))
    end

    # One request. Returns [status, raw body] and never raises on an HTTP error.
    def raw(method, path, json = nil)
      uri = URI.join(@base.to_s + "/", path.delete_prefix("/"))
      req = Net::HTTPGenericRequest.new(method, !json.nil?, true, uri.request_uri)
      req["X-Api-Key"] = @key
      req["Accept"] = "application/json"
      if json
        req["Content-Type"] = "application/json"
        req.body = json
      end
      res = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == "https", open_timeout: 15, read_timeout: 30) do |http|
        http.request(req)
      end
      [res.code.to_i, res.body.to_s]
    end

    # Retries 429 and 5xx with exponential backoff, raises Migrata::Error on other errors.
    def call(method, path, body = nil)
      json = body && JSON.generate(body)
      attempt = 0
      loop do
        status, text = raw(method, path, json)
        data = text.empty? ? {} : (JSON.parse(text) rescue { "message" => text })
        return data if status < 400

        raise Error.new(status, data) unless (status == 429 || status >= 500) && attempt < 4

        sleep(2**attempt)
        attempt += 1
      end
    end

    def validate(kind, request) = call("POST", KINDS.fetch(kind)[1], request.slice("source", "destination"))
    def create(kind, request) = call("POST", KINDS.fetch(kind)[0], request)
    def get(id) = call("GET", "/v1/#{URI.encode_www_form_component(id)}")
    def get_bulk(id) = call("GET", "/v1/bulk-migrations/#{URI.encode_www_form_component(id)}")
  end

  # X-MailMigrata-Signature is sha256=hex(HMAC_SHA256(secret, "{timestamp}.{body}")).
  def self.verify_signature(raw_body, timestamp, signature, secret, now: Time.now.to_i)
    return false if secret.to_s.empty? || timestamp.to_s !~ /\A\d+\z/ || signature.to_s.empty?
    return false if (now - timestamp.to_i).abs > 300 # 5 minute window

    expected = "sha256=" + OpenSSL::HMAC.hexdigest("SHA256", secret, "#{timestamp}.#{raw_body}")
    OpenSSL.fixed_length_secure_compare(expected, signature) rescue false
  end
end
