package dev.osatechgpt.widgets

enum class Phase { P0, P1, P2 }
enum class Theme { GRAFFITI, TOKYO, INDUSTRIAL, CYBERPUNK }
enum class Runtime(val label: String) { OSA_PROOF("OSA Proof"), NEUROSA("NeurOSA"), APR("APR"), MCP_GATE("MCP Gate") }

data class StateField(val name: String, val type: String)
data class Permissions(
    /** The runtimes that this widget may read. */ val reads: Set<Runtime>,
    /** The runtimes that its actions may change. */ val writes: Set<Runtime> = emptySet(),
)
data class WidgetManifest(
    val id: String, val title: String, val purpose: String, val phase: Phase,
    val stateVersion: Int, val state: List<StateField>, val actions: List<ActionSpec>, val permissions: Permissions,
    /** False: listed in the catalog and nothing more. The engine makes no instance of it. */ val implemented: Boolean,
) { fun action(id: String): ActionSpec? = actions.find { it.id == id } }

object WidgetRegistry {
    private val refresh = ActionSpec("refresh", ActionClass.READ)
    private val all = Runtime.entries.toSet()
    private fun planned(id: String, title: String, purpose: String, phase: Phase) =
        WidgetManifest(id, title, purpose, phase, 0, emptyList(), emptyList(), Permissions(emptySet()), implemented = false)

    val manifests: List<WidgetManifest> = listOf(
        WidgetManifest("yard", "YARD", "orkiestracja agentów", Phase.P0, 1,
            listOf(StateField("runtimes", "Observed<Link>[]"), StateField("missions", "Observed<Mission>[]"), StateField("agents", "Observed<Agent>[]")),
            listOf(refresh,
                ActionSpec("run_mission", ActionClass.GATE_0, setOf("mission_id"), mayCost = true),
                ActionSpec("cancel_mission", ActionClass.GATE_0, setOf("mission_id"), queueable = true)),
            Permissions(all, setOf(Runtime.OSA_PROOF)), true),
        planned("tokyo", "TOKYO", "kolejka misji", Phase.P1),
        planned("pit_stop", "PIT STOP", "diagnostyka i maintenance", Phase.P2),
        WidgetManifest("zero", "ZERO", "autoryzacja człowieka", Phase.P0, 1,
            listOf(StateField("latch", "Observed<Boolean>"), StateField("stops", "Observed<StopStatus>[]"), StateField("approvals", "Observed<Approval>[]")),
            listOf(refresh,
                ActionSpec("stop", ActionClass.IMMEDIATE, queueable = true),
                ActionSpec("resume", ActionClass.GATE_0)),
            Permissions(all, all), true),
        planned("dojo", "DOJO", "benchmarki", Phase.P2),
        planned("capsule", "CAPSULE", "osobisty agent", Phase.P1),
        WidgetManifest("cash_guard", "CASH GUARD", "kontrola kosztów", Phase.P0, 1,
            listOf(StateField("spent", "Observed<Money>[]"), StateField("limit", "Observed<Money>[]"), StateField("verdict", "Observed<CostVerdict>[]")),
            listOf(refresh, ActionSpec("set_limit", ActionClass.GATE_0, setOf("currency", "micros"))),
            Permissions(setOf(Runtime.OSA_PROOF, Runtime.APR)), true),
        planned("karczma", "KARCZMA", "komunikator", Phase.P1),
        planned("brain", "BRAIN", "kontrola pamięci", Phase.P2),
        planned("proof", "PROOF", "weryfikacja dowodów", Phase.P2),
    )
    fun get(id: String): WidgetManifest = manifests.find { it.id == id } ?: fail("WIDGET_UNKNOWN", id)
}

/** The colors of a theme. The Android layer paints with these alone. */
data class Palette(val ground: Int, val card: Int, val ink: Int, val soft: Int, val accent: Int, val alarm: Int)
object Themes {
    fun palette(t: Theme): Palette = when (t) {
        Theme.GRAFFITI -> Palette(0x2B1250, 0x3A1C68, 0xF4F6FA, 0xCDBFE6, 0xC8FF3E, 0xFF7CC6)
        Theme.TOKYO -> Palette(0x0B1026, 0x151C3D, 0xF2F4FF, 0xA9B2DA, 0xFF5D8F, 0xFFB03A)
        Theme.INDUSTRIAL -> Palette(0x1B1D1F, 0x2A2D30, 0xF3F1EA, 0xB9BBB5, 0xFFB000, 0xFF7A59)
        Theme.CYBERPUNK -> Palette(0x07090D, 0x10161D, 0xE8FBFF, 0x93B7C2, 0x2DF5E3, 0xFF5470)
    }
}
