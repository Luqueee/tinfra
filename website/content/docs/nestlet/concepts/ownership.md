---
title: Who destroys a machine
description: What keeps a machine alive, and what happens when your program or the host dies.
group: Concepts
order: 63
---

Whoever starts a machine owns it. A program that exits takes its machines with it, a CLI `run` without `--rm` leaves the machine running, and a detached machine outlives its client. The rest of this page gives the exact rules.

## Owners

| How you started it                               | Who destroys it                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| SDK `start` / `Start`                            | You, with `destroy()` or the end of the block. If your program dies, it goes with the engine, or the host reclaims it |
| `client.close()`                                 | Destroys every machine the client holds                                                                               |
| Lease (`lease=True`, `Machine.create`) on a host | The host, when nobody renews the lease                                                                                |
| Detached on a host                               | You. It outlives the client                                                                                           |
| `nestlet run`                                    | You, with `nestlet rm`. `--rm` removes it when the command ends                                                       |

`client.machines.open(id)` (Go: `OpenMachine`) returns a read-only view. It neither keeps a machine alive nor destroys it. `abandon()` gives up ownership without waiting, and the host reclaims the machine.

## When things die

- **Your program is killed, embedded engine**: the engine ends with the process, and so do its machines.
- **Your program is killed, installed host**: the host notices the missing owner and reclaims the machine after its lease grace period, `lease_ms` in [host.json](/docs/nestlet/reference/configuration), 3 seconds by default.
- **The host stops**: machines made with `--rm`, a lease or an owner connection are deleted. A detached image machine without volumes, offline or on NAT, is kept, listed as stopped and not started again by itself. Its memory is lost. Machines with volumes, bridges or system disks, and forks, are deleted.
- **The host crashes**: running machines are lost.

The embedded engine refuses `detached`, because nothing outlives your process.

## Cleaning up

Destroy machines yourself anyway. `await using`, `async with` and a deferred `Destroy` with `context.WithoutCancel` run on errors and cancellation. In shell scripts, remove machines in a `trap`. `nestlet ps` lists what is left on an installed host.

## Related

- [Storage](/docs/nestlet/concepts/storage)
- [Run a command](/docs/nestlet/guides/run-command)
- [Integration tests](/docs/nestlet/guides/integration-tests)
