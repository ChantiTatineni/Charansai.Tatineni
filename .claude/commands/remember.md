---
description: Save a durable fact to shared hive memory (add "pin" to keep it forever).
argument-hint: <key> <fact> [pin]
---
Save this to hive memory: $ARGUMENTS

Choose a short, hierarchical key (for example `api/auth-scheme`) if none was given, write the fact so it stands on its own, set importance by how costly it would be to forget, and pin it only if the user said "pin" or it is a contract the whole hive must honour. Use `memory_remember`, then confirm the key.
