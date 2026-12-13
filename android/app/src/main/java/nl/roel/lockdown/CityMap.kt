package nl.roel.lockdown

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject

private val ERAS = listOf("Village", "Town", "City", "Metropolis", "Neon Tokyo")
private val HOUSE_POPULATION = intArrayOf(2, 6, 16, 40, 100)

/** One tile of the city: kind ("road", "house", …) and level 1–5. */
private data class MapTile(val kind: String, val level: Int)

private data class CityInfo(
    val era: Int,
    val grid: List<List<MapTile?>>,
    val coins: Int,
    val gems: Int,
    val stepsToday: Int?,
    val kcalToday: Int?,
)

private fun parseCity(json: String): CityInfo {
    val o = JSONObject(json)
    val state = o.getJSONObject("state")
    val rows = state.getJSONArray("grid")
    val grid = (0 until rows.length()).map { y ->
        val row = rows.getJSONArray(y)
        (0 until row.length()).map { x ->
            row.optJSONObject(x)?.let { MapTile(it.getString("k"), it.optInt("l", 1)) }
        }
    }
    val wallet = o.getJSONObject("wallet")
    val today = wallet.optJSONObject("today")
    return CityInfo(
        era = state.optInt("era", 1),
        grid = grid,
        coins = wallet.optInt("coins"),
        gems = wallet.optInt("gems"),
        stepsToday = today?.takeIf { !it.isNull("steps") }?.optInt("steps"),
        kcalToday = today?.takeIf { !it.isNull("calories") }?.optInt("calories"),
    )
}

/** Colour of a tile seen from above: brighter and bolder the higher its level. */
private fun tileColor(tile: MapTile?, era: Int): Color = when (tile?.kind) {
    null -> if (era >= 5) Color(0xFF2F3B35) else Color(0xFF6F8A55)
    "road" -> if (era <= 1) Color(0xFF9A7A52) else Color(0xFF34363C)
    "park" -> Color(0xFF4F8A40)
    "house" -> listOf(0xFFE8D6B8, 0xFFB86A52, 0xFFD9D2C3, 0xFFC9CED6, 0xFF9483D6)[tile.level - 1].let(::Color)
    "shop" -> listOf(0xFFC98A4A, 0xFFD9A06A, 0xFFE0B87A, 0xFF7FA6B5, 0xFFE0709E)[tile.level - 1].let(::Color)
    "office" -> listOf(0xFF8A5A44, 0xFFA9B0B8, 0xFF6F8FB0, 0xFF5F86AD, 0xFF6CC4D8)[tile.level - 1].let(::Color)
    else -> Color.Gray
}

/**
 * Your world from straight above: a flat 12×12 map with the stats under it. Deliberately simple and light, no 3D.
 */
@Composable
fun MapPage(resumes: Int, accent: Color, muted: Color, card: Color) {
    val context = LocalContext.current
    var city by remember { mutableStateOf<CityInfo?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(resumes) {
        while (true) {
            val json = withContext(Dispatchers.IO) { Api.get(context, "/api/city") }
            if (json != null) {
                city = runCatching { parseCity(json) }.getOrNull()
                failed = city == null
            } else failed = city == null
            delay(60_000)
        }
    }
    val c = city
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        if (c == null) {
            Text(if (failed) "Kaart laden lukt niet. Klopt je token?" else "Kaart laden…", color = muted)
            return@Column
        }
        val era = c.era.coerceIn(1, 5)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Column {
                Text("TIJDPERK $era", color = muted, fontSize = 12.sp, letterSpacing = 2.sp)
                Text(ERAS[era - 1], color = accent, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Box(
            Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(18.dp))
                .background(if (era >= 5) Color(0xFF0B1020) else Color(0xFF1E4A52)),
        ) {
            Canvas(Modifier.fillMaxWidth().aspectRatio(1f).padding(10.dp)) {
                val n = c.grid.size.coerceAtLeast(1)
                val cell = size.width / n
                // sand around the island
                drawRoundRect(Color(0xFFD8C59C), Offset(-4f, -4f), Size(size.width + 8f, size.height + 8f), CornerRadius(10f))
                c.grid.forEachIndexed { y, row ->
                    row.forEachIndexed { x, tile ->
                        val topLeft = Offset(x * cell, y * cell)
                        drawRect(tileColor(null, era), topLeft, Size(cell, cell))
                        if (tile == null) return@forEachIndexed
                        if (tile.kind == "road" || tile.kind == "park") {
                            drawRect(tileColor(tile, era), topLeft, Size(cell, cell))
                            if (tile.kind == "park") drawCircle(Color(0xFF3D6B33), cell * 0.22f, topLeft + Offset(cell / 2, cell / 2))
                        } else {
                            // A building: bigger footprint and a darker "roof" the higher it is.
                            val inset = cell * (0.26f - tile.level * 0.035f)
                            val base = tileColor(tile, era)
                            drawRect(Color(0x33000000), topLeft + Offset(inset + 2f, inset + 2f), Size(cell - 2 * inset, cell - 2 * inset))
                            drawRect(base, topLeft + Offset(inset, inset), Size(cell - 2 * inset, cell - 2 * inset))
                            val roof = cell * 0.18f
                            drawRect(base.copy(alpha = 1f).darker(), topLeft + Offset(inset + roof, inset + roof), Size(cell - 2 * (inset + roof), cell - 2 * (inset + roof)))
                        }
                    }
                }
            }
        }
        val buildings = c.grid.flatten().filterNotNull().filter { it.kind != "road" }
        val population = buildings.filter { it.kind == "house" }.sumOf { HOUSE_POPULATION[(it.level - 1).coerceIn(0, 4)] }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Stat("Inwoners", "$population", card, accent, muted, Modifier.weight(1f))
            Stat("Gebouwen", "${buildings.size}", card, accent, muted, Modifier.weight(1f))
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Stat("Munten", "${c.coins}", card, Color(0xFFDCBF72), muted, Modifier.weight(1f))
            Stat("Edelstenen", "${c.gems}", card, Color(0xFF6CC4D8), muted, Modifier.weight(1f))
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Stat("Stappen vandaag", c.stepsToday?.let { "$it / 10000" } ?: "–", card, accent, muted, Modifier.weight(1f))
            Stat("Actieve kcal", c.kcalToday?.let { "$it / 600" } ?: "–", card, accent, muted, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            for ((label, color) in listOf("Huis" to tileColor(MapTile("house", 1), era), "Winkel" to tileColor(MapTile("shop", 1), era),
                "Kantoor" to tileColor(MapTile("office", 3), era), "Park" to tileColor(MapTile("park", 1), era))) {
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Box(Modifier.size(12.dp).clip(RoundedCornerShape(3.dp)).background(color))
                    Text(label, color = muted, fontSize = 12.sp)
                }
            }
        }
        Text("Bouwen en upgraden doe je op de website onder City.", color = muted, fontSize = 13.sp)
    }
}

private fun Color.darker() = Color(red * 0.72f, green * 0.72f, blue * 0.72f, alpha)

@Composable
private fun Stat(label: String, value: String, card: Color, color: Color, muted: Color, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(14.dp)).background(card).padding(14.dp)) {
        Text(label.uppercase(), color = muted, fontSize = 11.sp, letterSpacing = 1.sp)
        Text(value, color = color, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
    }
}
