# Sinatra server with:
#   POST /api/migrations       browser -> your server -> Migrata (the key stays here)
#   GET  /api/migrations/:id   status for the browser
#   POST /webhooks/migrata     signed webhook receiver
#
#   bundle exec ruby server.rb
#
# In Rails, read request.raw_post in the webhook action and skip CSRF protection for it.
#
# IMPORTANT: in a real app, authenticate your own user on the /api routes and
# check that they may start a migration. This example leaves that out.
require "set"
require "sinatra"
require_relative "migrata"

set :bind, "127.0.0.1"
set :port, Integer(ENV.fetch("PORT", "3000"))

API = Migrata::Client.new
WEBHOOK_SECRET = ENV.fetch("MIGRATA_WEBHOOK_SECRET", "")
SEEN = Set.new # use a database or cache in production
SEEN_LOCK = Mutex.new

before { content_type :json }

post "/api/migrations" do
  input = JSON.parse(request.body.read) rescue nil
  kind = input.is_a?(Hash) ? input["kind"] : nil
  unless Migrata::KINDS.key?(kind) && input["request"].is_a?(Hash)
    halt 400, { code: "invalid_body", message: "kind must be mail, files, calendars or contacts." }.to_json
  end
  status_code, body = API.raw("POST", Migrata::KINDS[kind][0], JSON.generate(input["request"]))
  [status_code, body]
end

get "/api/migrations/:id" do
  halt 400, { code: "invalid_id", message: "Bad id." }.to_json unless params[:id].match?(/\A[A-Za-z0-9_-]{1,100}\z/)
  API.raw("GET", "/v1/#{params[:id]}")
end

post "/webhooks/migrata" do
  request.body.rewind
  raw = request.body.read # verify the raw bytes, before any JSON parsing
  ok = Migrata.verify_signature(raw, request.env["HTTP_X_MAILMIGRATA_TIMESTAMP"],
                                request.env["HTTP_X_MAILMIGRATA_SIGNATURE"], WEBHOOK_SECRET)
  halt 401 unless ok

  delivery = request.env["HTTP_X_MAILMIGRATA_DELIVERY"]
  fresh = delivery.nil? || SEEN_LOCK.synchronize { SEEN.add?(delivery) } # retries can repeat a delivery
  if fresh
    event = JSON.parse(raw)
    Thread.new do # answer fast; work after
      data = event["data"] || {}
      puts "#{event['event']} for #{data['id']}: #{data['status']}"
    end
  end
  status 200
  ""
end

error do
  status 502
  { code: "upstream_error", message: "Could not reach the Migrata API." }.to_json
end
