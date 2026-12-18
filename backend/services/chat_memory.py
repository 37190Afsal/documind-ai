# ==========================================
# DOCUMIND AI - CHAT MEMORY SERVICE
# ==========================================

DEFAULT_HISTORY_LIMIT = 6
MAX_HISTORY_ANSWER_CHARS = 600


# Step 8.1 - Retrieve Previous Chat Messages
async def get_recent_chat_history(
    db,
    session_id,
    user_id,
    limit: int = DEFAULT_HISTORY_LIMIT
):
    """
    Retrieve recent conversation history
    from a particular chat session using projected fields.
    """

    if limit <= 0:
        raise ValueError("Limit must be greater than zero")

    cursor = (
        db["chat_messages"]
        .find(
            {
                "session_id": session_id,
                "user_id": user_id
            },
            {
                "_id": 0,
                "question": 1,
                "answer": 1
            }
        )
        .sort("created_at", -1)
        .limit(limit)
    )

    messages = await cursor.to_list(length=limit)

    # Reverse messages to maintain chronological order
    messages.reverse()

    return [
        {
            "question": message["question"],
            "answer": message["answer"]
        }
        for message in messages
    ]


# Step 8.2 - Prepare Conversation Context
def prepare_conversation_context(
    conversation_history: list[dict]
) -> str:
    """
    Convert previous chat messages into compact
    readable conversation context for Gemini.
    """

    if not conversation_history:
        return "None."

    context = []

    for message in conversation_history:
        answer = (message.get("answer") or "").strip()
        if len(answer) > MAX_HISTORY_ANSWER_CHARS:
            answer = answer[:MAX_HISTORY_ANSWER_CHARS] + "..."

        context.append(f"User: {message['question']}")
        context.append(f"Assistant: {answer}")

    return "\n".join(context)
