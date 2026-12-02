using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CodeSage.Api.Domain;

namespace CodeSage.Api.Application;

public sealed class StripeBillingService(HttpClient http, IConfiguration configuration)
{
    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(configuration["Stripe:SecretKey"]) &&
        !string.IsNullOrWhiteSpace(configuration["Stripe:WebhookSecret"]);

    public bool IsPlanCheckoutAvailable(BillingPlan plan) => IsConfigured && !plan.CustomPricing && !string.IsNullOrWhiteSpace(plan.PriceId);

    public bool IsCheckoutConfigured(IEnumerable<BillingPlan> plans) =>
        !string.IsNullOrWhiteSpace(configuration["Stripe:SecretKey"]) &&
        !string.IsNullOrWhiteSpace(configuration["Stripe:WebhookSecret"]) &&
        plans.Any(plan => !plan.CustomPricing && !string.IsNullOrWhiteSpace(plan.PriceId));

    public async Task<string> CreateCheckoutSessionAsync(AppUser user, BillingPlan plan, CancellationToken cancellationToken)
    {
        var secret = configuration["Stripe:SecretKey"];
        if (string.IsNullOrWhiteSpace(secret) || string.IsNullOrWhiteSpace(plan.PriceId))
            throw new StripeBillingException("Stripe is not fully configured for this plan.");

        var baseUrl = (configuration["Stripe:ReturnBaseUrl"] ?? configuration["Frontend:Origin"] ?? "http://localhost:3000").TrimEnd('/');
        var values = new Dictionary<string, string>
        {
            ["mode"] = "subscription",
            ["line_items[0][price]"] = plan.PriceId,
            ["line_items[0][quantity]"] = "1",
            ["success_url"] = configuration["Stripe:SuccessUrl"] ?? $"{baseUrl}/dashboard?billing=success&session_id={{CHECKOUT_SESSION_ID}}",
            ["cancel_url"] = configuration["Stripe:CancelUrl"] ?? $"{baseUrl}/dashboard?billing=canceled",
            ["client_reference_id"] = user.Id.ToString(),
            ["allow_promotion_codes"] = "true",
            ["metadata[userId]"] = user.Id.ToString(),
            ["metadata[planId]"] = plan.Id,
            ["subscription_data[metadata][userId]"] = user.Id.ToString(),
            ["subscription_data[metadata][planId]"] = plan.Id,
        };
        if (!string.IsNullOrWhiteSpace(user.StripeCustomerId)) values["customer"] = user.StripeCustomerId;
        else values["customer_email"] = user.Email;

        using var request = CreateRequest(HttpMethod.Post, "checkout/sessions", secret, values);
        using var response = await http.SendAsync(request, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode) throw StripeError(body, "Stripe could not create checkout. Verify the Price ID belongs to your Stripe account and matches its test/live key.");
        using var document = JsonDocument.Parse(body);
        return document.RootElement.TryGetProperty("url", out var url) && Uri.TryCreate(url.GetString(), UriKind.Absolute, out var checkoutUrl)
            ? checkoutUrl.ToString()
            : throw new StripeBillingException("Stripe did not return a valid checkout URL.");
    }

    public async Task<string> CreatePortalSessionAsync(string customerId, CancellationToken cancellationToken)
    {
        var secret = configuration["Stripe:SecretKey"];
        if (string.IsNullOrWhiteSpace(secret)) throw new StripeBillingException("Stripe secret key is not configured.");
        var baseUrl = (configuration["Stripe:ReturnBaseUrl"] ?? configuration["Frontend:Origin"] ?? "http://localhost:3000").TrimEnd('/');
        var values = new Dictionary<string, string>
        {
            ["customer"] = customerId,
            ["return_url"] = configuration["Stripe:PortalReturnUrl"] ?? $"{baseUrl}/dashboard?billing=portal-return",
        };
        using var request = CreateRequest(HttpMethod.Post, "billing_portal/sessions", secret, values);
        using var response = await http.SendAsync(request, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode) throw StripeError(body, "Stripe could not open the billing portal. Verify that the customer portal is enabled in Stripe.");
        using var document = JsonDocument.Parse(body);
        return document.RootElement.TryGetProperty("url", out var url) && Uri.TryCreate(url.GetString(), UriKind.Absolute, out var portalUrl)
            ? portalUrl.ToString()
            : throw new StripeBillingException("Stripe did not return a valid billing portal URL.");
    }

    public async Task<StripeSubscriptionSnapshot?> SyncCompletedCheckoutAsync(AppUser user, string sessionId, CancellationToken cancellationToken)
    {
        var secret = configuration["Stripe:SecretKey"];
        if (string.IsNullOrWhiteSpace(secret)) throw new StripeBillingException("Stripe secret key is not configured.");
        if (string.IsNullOrWhiteSpace(sessionId) || sessionId.Length > 255 || !sessionId.StartsWith("cs_", StringComparison.Ordinal)) return null;

        using var sessionRequest = new HttpRequestMessage(HttpMethod.Get, $"checkout/sessions/{Uri.EscapeDataString(sessionId)}?expand[]=subscription");
        sessionRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
        using var sessionResponse = await http.SendAsync(sessionRequest, cancellationToken);
        var sessionBody = await sessionResponse.Content.ReadAsStringAsync(cancellationToken);
        if (!sessionResponse.IsSuccessStatusCode) throw StripeError(sessionBody, "Stripe could not confirm the checkout session.");

        using var sessionDocument = JsonDocument.Parse(sessionBody);
        var session = sessionDocument.RootElement;
        var clientReferenceId = session.TryGetProperty("client_reference_id", out var reference) ? reference.GetString() : null;
        var metadata = session.TryGetProperty("metadata", out var sessionMetadata) ? sessionMetadata : default;
        var metadataUserId = metadata.ValueKind == JsonValueKind.Object && metadata.TryGetProperty("userId", out var userValue) ? userValue.GetString() : null;
        var planId = metadata.ValueKind == JsonValueKind.Object && metadata.TryGetProperty("planId", out var planValue) ? planValue.GetString() : null;
        var mode = session.TryGetProperty("mode", out var modeValue) ? modeValue.GetString() : null;
        var status = session.TryGetProperty("status", out var statusValue) ? statusValue.GetString() : null;
        if (clientReferenceId != user.Id.ToString() || metadataUserId != user.Id.ToString() || mode != "subscription" || status != "complete") return null;

        var subscriptionField = session.TryGetProperty("subscription", out var subscriptionValue) ? subscriptionValue : default;
        var subscriptionId = subscriptionField.ValueKind == JsonValueKind.String
            ? subscriptionField.GetString()
            : subscriptionField.ValueKind == JsonValueKind.Object && subscriptionField.TryGetProperty("id", out var subscriptionIdValue) ? subscriptionIdValue.GetString() : null;
        if (string.IsNullOrWhiteSpace(subscriptionId) || string.IsNullOrWhiteSpace(planId)) return null;

        var subscription = subscriptionField.ValueKind == JsonValueKind.Object ? subscriptionField : default;
        var customerId = session.TryGetProperty("customer", out var sessionCustomer) ? ReadExpandableId(sessionCustomer) : null;
        if (subscription.ValueKind != JsonValueKind.Object)
        {
            using var subscriptionRequest = new HttpRequestMessage(HttpMethod.Get, $"subscriptions/{Uri.EscapeDataString(subscriptionId)}");
            subscriptionRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
            using var subscriptionResponse = await http.SendAsync(subscriptionRequest, cancellationToken);
            var subscriptionBody = await subscriptionResponse.Content.ReadAsStringAsync(cancellationToken);
            if (!subscriptionResponse.IsSuccessStatusCode) throw StripeError(subscriptionBody, "Stripe could not confirm the subscription status.");
            using var subscriptionDocument = JsonDocument.Parse(subscriptionBody);
            return ApplySubscription(user, subscriptionDocument.RootElement, customerId, subscriptionId, planId);
        }
        return ApplySubscription(user, subscription, customerId, subscriptionId, planId);
    }

    public async Task<StripeSubscriptionSnapshot?> SyncAccountSubscriptionAsync(AppUser user, CancellationToken cancellationToken)
    {
        var secret = configuration["Stripe:SecretKey"];
        if (string.IsNullOrWhiteSpace(secret)) throw new StripeBillingException("Stripe secret key is not configured.");
        if (!string.IsNullOrWhiteSpace(user.StripeSubscriptionId))
        {
            using var currentRequest = new HttpRequestMessage(HttpMethod.Get, $"subscriptions/{Uri.EscapeDataString(user.StripeSubscriptionId)}");
            currentRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
            using var currentResponse = await http.SendAsync(currentRequest, cancellationToken);
            var currentBody = await currentResponse.Content.ReadAsStringAsync(cancellationToken);
            if (!currentResponse.IsSuccessStatusCode) throw StripeError(currentBody, "Stripe could not refresh this subscription's status.");
            using var currentDocument = JsonDocument.Parse(currentBody);
            var current = currentDocument.RootElement;
            var currentMetadata = current.TryGetProperty("metadata", out var currentMetadataValue) ? currentMetadataValue : default;
            var currentPlanId = currentMetadata.ValueKind == JsonValueKind.Object && currentMetadata.TryGetProperty("planId", out var currentPlanValue) ? currentPlanValue.GetString() : null;
            if (string.IsNullOrWhiteSpace(currentPlanId)) currentPlanId = user.BillingPlanId;
            return ApplySubscription(user, current, user.StripeCustomerId, user.StripeSubscriptionId, currentPlanId);
        }
        var email = Uri.EscapeDataString(user.Email);
        using var customerRequest = new HttpRequestMessage(HttpMethod.Get, $"customers?email={email}&limit=10");
        customerRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
        using var customerResponse = await http.SendAsync(customerRequest, cancellationToken);
        var customerBody = await customerResponse.Content.ReadAsStringAsync(cancellationToken);
        if (!customerResponse.IsSuccessStatusCode) throw StripeError(customerBody, "Stripe could not find the billing customer for this account.");
        using var customerDocument = JsonDocument.Parse(customerBody);
        if (!customerDocument.RootElement.TryGetProperty("data", out var customers) || customers.ValueKind != JsonValueKind.Array) return null;
        foreach (var customer in customers.EnumerateArray())
        {
            if (!customer.TryGetProperty("email", out var customerEmail) || !string.Equals(customerEmail.GetString(), user.Email, StringComparison.OrdinalIgnoreCase)) continue;
            if (!customer.TryGetProperty("id", out var customerIdValue) || customerIdValue.GetString() is not { Length: > 0 } customerId) continue;
            using var subscriptionRequest = new HttpRequestMessage(HttpMethod.Get, $"subscriptions?customer={Uri.EscapeDataString(customerId)}&status=all&limit=10");
            subscriptionRequest.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
            using var subscriptionResponse = await http.SendAsync(subscriptionRequest, cancellationToken);
            var subscriptionBody = await subscriptionResponse.Content.ReadAsStringAsync(cancellationToken);
            if (!subscriptionResponse.IsSuccessStatusCode) throw StripeError(subscriptionBody, "Stripe could not retrieve this customer's subscription.");
            using var subscriptionDocument = JsonDocument.Parse(subscriptionBody);
            if (!subscriptionDocument.RootElement.TryGetProperty("data", out var subscriptions) || subscriptions.ValueKind != JsonValueKind.Array) continue;
            foreach (var subscription in subscriptions.EnumerateArray())
            {
                var metadata = subscription.TryGetProperty("metadata", out var subscriptionMetadata) ? subscriptionMetadata : default;
                var metadataUserId = metadata.ValueKind == JsonValueKind.Object && metadata.TryGetProperty("userId", out var userValue) ? userValue.GetString() : null;
                var planId = metadata.ValueKind == JsonValueKind.Object && metadata.TryGetProperty("planId", out var planValue) ? planValue.GetString() : null;
                if (metadataUserId != user.Id.ToString() || string.IsNullOrWhiteSpace(planId)) continue;
                if (!subscription.TryGetProperty("id", out var idValue) || idValue.GetString() is not { Length: > 0 } subscriptionId) continue;
                var synced = ApplySubscription(user, subscription, customerId, subscriptionId, planId);
                if (synced is not null) return synced;
            }
        }
        return null;
    }

    private StripeSubscriptionSnapshot? ApplySubscription(AppUser user, JsonElement subscription, string? customerId, string subscriptionId, string planId)
    {
        var metadata = subscription.TryGetProperty("metadata", out var subscriptionMetadata) ? subscriptionMetadata : default;
        var metadataUserId = metadata.ValueKind == JsonValueKind.Object && metadata.TryGetProperty("userId", out var userValue) ? userValue.GetString() : null;
        if (metadataUserId != user.Id.ToString()) return null;
        customerId ??= subscription.TryGetProperty("customer", out var customer) ? ReadExpandableId(customer) : null;
        var status = subscription.TryGetProperty("status", out var statusValue) ? statusValue.GetString() ?? "unknown" : "unknown";
        DateTime? periodEnd = subscription.TryGetProperty("current_period_end", out var periodValue) && periodValue.TryGetInt64(out var timestamp)
            ? DateTimeOffset.FromUnixTimeSeconds(timestamp).UtcDateTime
            : null;
        DateTime? periodStart = subscription.TryGetProperty("current_period_start", out var periodStartValue) && periodStartValue.TryGetInt64(out var startTimestamp)
            ? DateTimeOffset.FromUnixTimeSeconds(startTimestamp).UtcDateTime
            : null;
        var cancelAtPeriodEnd = subscription.TryGetProperty("cancel_at_period_end", out var cancelValue) && cancelValue.ValueKind == JsonValueKind.True;
        user.StripeCustomerId = customerId ?? user.StripeCustomerId;
        user.StripeSubscriptionId = subscriptionId;
        user.BillingStatus = status;
        user.BillingPlanId = status is "active" or "trialing" or "past_due" ? planId : configuration["Billing:DefaultPlanId"] ?? "starter";
        user.BillingPeriodEnd = periodEnd;
        user.BillingCancelAtPeriodEnd = cancelAtPeriodEnd;
        return new StripeSubscriptionSnapshot(planId, status, periodEnd, cancelAtPeriodEnd, subscriptionId, customerId, periodStart);
    }

    private static string? ReadExpandableId(JsonElement value) => value.ValueKind == JsonValueKind.String
        ? value.GetString()
        : value.ValueKind == JsonValueKind.Object && value.TryGetProperty("id", out var id) ? id.GetString() : null;

    public bool VerifyWebhook(string payload, string? signatureHeader)
    {
        var secret = configuration["Stripe:WebhookSecret"];
        if (string.IsNullOrWhiteSpace(secret) || string.IsNullOrWhiteSpace(signatureHeader)) return false;
        long timestamp = 0;
        var signatures = new List<string>();
        foreach (var part in signatureHeader.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var separator = part.IndexOf('=');
            if (separator < 0) continue;
            var key = part[..separator];
            var value = part[(separator + 1)..];
            if (key == "t") long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out timestamp);
            if (key == "v1") signatures.Add(value);
        }
        var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        if (timestamp <= 0 || Math.Abs(now - timestamp) > 300 || signatures.Count == 0) return false;
        var signedPayload = Encoding.UTF8.GetBytes($"{timestamp}.{payload}");
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), signedPayload);
        foreach (var signature in signatures)
        {
            try
            {
                var supplied = Convert.FromHexString(signature);
                if (supplied.Length == expected.Length && CryptographicOperations.FixedTimeEquals(supplied, expected)) return true;
            }
            catch (FormatException) { }
        }
        return false;
    }

    private static HttpRequestMessage CreateRequest(HttpMethod method, string path, string secret, Dictionary<string, string> values)
    {
        var request = new HttpRequestMessage(method, path) { Content = new FormUrlEncodedContent(values) };
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", secret);
        request.Headers.UserAgent.ParseAdd("CodeSageAI/1.0");
        return request;
    }

    private static StripeBillingException StripeError(string responseBody, string fallback)
    {
        try
        {
            using var error = JsonDocument.Parse(responseBody);
            if (error.RootElement.TryGetProperty("error", out var stripeError) && stripeError.TryGetProperty("message", out var message) && message.GetString() is { Length: > 0 } text)
                return new StripeBillingException($"Stripe rejected the request: {text}");
        }
        catch (JsonException) { }
        return new StripeBillingException(fallback);
    }
}

public sealed class StripeBillingException(string message) : Exception(message);
public sealed record StripeSubscriptionSnapshot(string PlanId, string Status, DateTime? PeriodEnd, bool CancelAtPeriodEnd, string StripeSubscriptionId, string? StripeCustomerId, DateTime? PeriodStart);
