sealed class SessionIdleTimer(TimeProvider clock)
{
    private static readonly TimeSpan IdleTimeout = TimeSpan.FromMinutes(10);
    private (int Session, int Sunshine, long Since)? idleSince;

    public bool IsExpired(OpenStreamSession session)
    {
        if (session.NormalizedState != "running" || session.RdpSessionId <= 0 || session.SunshinePid <= 0 ||
            session.ClientsMoonlight is not 0 || session.ClientsWebRtc is not 0)
        {
            Reset();
            return false;
        }

        if (idleSince is not { } idle || idle.Session != session.RdpSessionId ||
            idle.Sunshine != session.SunshinePid)
        {
            idleSince = (session.RdpSessionId, session.SunshinePid, clock.GetTimestamp());
            return false;
        }

        return clock.GetElapsedTime(idle.Since) >= IdleTimeout;
    }

    public void Reset() => idleSince = null;
}

sealed record OpenStreamSession(
    Guid Id, string State, bool Isolated, bool Local, bool IsolatedEphemeral,
    int RdpSessionId, int SunshinePid, int? ClientsMoonlight, int? ClientsWebRtc)
{
    public string NormalizedState => State.ToLowerInvariant();
}
