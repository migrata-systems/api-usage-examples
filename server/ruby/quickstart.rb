# Validate, create and follow one migration.
#   MIGRATA_API_KEY=... ruby quickstart.rb mail ../../requests/mail-imap.json
require_relative "migrata"

kind, file = ARGV
unless Migrata::KINDS.key?(kind) && file
  warn "Usage: ruby quickstart.rb <mail|files|calendars|contacts> <request.json>"
  exit 2
end
request = JSON.parse(File.read(file))
api = Migrata::Client.new

# 1. Pre-flight. Wrong credentials are the most common reason a job fails.
check = api.validate(kind, request)
%w[source destination].each do |side|
  next unless (r = check[side])

  state = r["verified"] ? "OK" : "FAILED (#{r['failureReason']})"
  puts "#{side}: #{state} #{r['message']}"
end

# 2. Create the job.
job = api.create(kind, request)
puts "Created #{job['id']} (#{job['status']})"

# 3. OAuth accounts must consent in a browser. Never send the API key on these links.
if job["status"] == "awaiting_authorization"
  %w[source destination].each do |side|
    url = job["#{side}AuthorizationUrl"]
    puts "Open to authorize the #{side}: #{url}" if url
  end
end

# 4. Poll (or use webhooks instead, see server.rb).
interval = Float(ENV.fetch("POLL_SECONDS", "10"))
until Migrata::TERMINAL.include?(job["status"])
  sleep interval
  job = api.get(job["id"])
  progress = job["totalMessages"].to_i.positive? ? " #{job['messagesCopied']}/#{job['totalMessages']}" : ""
  puts "#{Time.now.utc.strftime('%FT%TZ')} #{job['status']}#{progress}"
end
puts job["status"] == "Completed" ? "Done." : "Ended: #{job['status']} #{job['error']}"
