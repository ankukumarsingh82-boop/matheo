from __future__ import annotations

import asyncio

from marking_scheme import seed_pgvector_index


async def main() -> None:
    result = await seed_pgvector_index()
    print(result)


if __name__ == "__main__":
    asyncio.run(main())
