# Cutover crash outcomes

Written before the matrix runs. Do not edit without a deliberate commit that says why.

| point                  | marker after kill   | boot record after kill | recovery action | authoritative |
| ---------------------- | ------------------- | ---------------------- | --------------- | ------------- |
| schema_partial         | preparing           | active on sqlite       | rolled_back     | sqlite        |
| gate_closed            | preparing           | migrating on sqlite    | rolled_back     | sqlite        |
| draining               | preparing           | migrating on sqlite    | rolled_back     | sqlite        |
| copy_chunk             | preparing           | migrating on sqlite    | rolled_back     | sqlite        |
| verify_partial         | preparing           | migrating on sqlite    | rolled_back     | sqlite        |
| verified               | pending             | migrating on sqlite    | rolled_back     | sqlite        |
| swap_started           | pending             | migrating on sqlite    | rolled_back     | sqlite        |
| flipped                | pending             | active on postgres     | rolled_forward  | postgres      |
| rollback_table_dropped | preparing or absent | active on sqlite       | rolled_back     | sqlite        |
