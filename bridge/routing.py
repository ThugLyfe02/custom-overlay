"""Closed routing policy; receives metadata only, never a prompt or data payload."""
import json
import re
import sys

LOCAL = {"strategy.multiverse", "strategy.nash", "ui.syntax"}
KEYS = {"task", "classification", "budgetMs", "consentExternal", "providerApproved", "zeroRetentionVerified"}

def route(x):
    if (not isinstance(x, dict) or set(x) != KEYS or not isinstance(x["task"], str)
        or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", x["task"].replace(".", "-"))
        or x["classification"] not in ("synthetic", "public", "confidential", "restricted")
        or type(x["budgetMs"]) is not int or not 1 <= x["budgetMs"] <= 60000
        or any(type(x[k]) is not bool for k in ("consentExternal", "providerApproved", "zeroRetentionVerified"))):
        raise ValueError("invalid route contract")
    def result(route, reason):
        return {"route": route, "reason": reason, "productionAuthority": False}
    if x["classification"] == "restricted":
        return result("ABSTAIN", "RESTRICTED_DATA")
    if x["task"] in LOCAL:
        return result("LOCAL_DETERMINISTIC", "CLOSED_CAPABILITY")
    if x["budgetMs"] < 100:
        return result("ABSTAIN", "NO_QUALIFIED_FAST_MODEL")
    if x["classification"] == "confidential" or not all(x[k] for k in ("consentExternal", "providerApproved", "zeroRetentionVerified")):
        return result("ABSTAIN", "EXTERNAL_POLICY_DENIED")
    return result("FRONTIER_REVIEW_REQUIRED", "NO_CONFIGURED_MODEL_ADAPTER")

if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(16385)
        if len(raw) > 16384:
            raise ValueError("routing input budget")
        def unique(pairs):
            out = {}
            for k, v in pairs:
                if k in out:
                    raise ValueError("duplicate key")
                out[k] = v
            return out
        data = json.loads(raw, object_pairs_hook=unique)
        if not isinstance(data, list) or not 1 <= len(data) <= 64:
            raise ValueError("routing batch budget")
        print(json.dumps([route(x) for x in data], separators=(",", ":")))
    except (ValueError, TypeError, KeyError):
        sys.exit(65)
