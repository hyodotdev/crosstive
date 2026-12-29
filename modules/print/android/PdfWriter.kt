package io.github.hyodotdev.crosstive.print

import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.OutputStream
import java.util.Locale
import java.util.zip.DeflaterOutputStream

/** The size of a page and the space on every side, in points. */
internal class Paper(val width: Double, val height: Double, val margin: Double) {
    val contentWidth get() = width - 2 * margin
    val contentHeight get() = height - 2 * margin

    /** What is wrong with it, or `null`. A comparison with a value that is not a number is false. */
    val problem
        get() = when {
            !(margin >= 0 && minOf(width, height) > 0) -> "A side or the margin is not a length."
            !(maxOf(width, height) <= LONGEST) -> "A side is longer than 14400 points."
            !(minOf(contentWidth, contentHeight) >= 1) -> "The margins leave no room on the page."
            else -> null
        }

    private companion object {
        /** The longest side a page of a PDF can have. */
        const val LONGEST = 14_400.0
    }
}

/** A word and where it stands, in points from the top left of the margins. */
internal class Word(val text: String, val x: Double, val y: Double, val width: Double, val height: Double)

/** A picture of a page as a PDF stores it. */
internal class PageImage private constructor(
    private val width: Int,
    private val height: Int,
    private val filter: String,
    val data: ByteArray
) {
    val header
        get() = "/Type/XObject/Subtype/Image/Width $width/Height $height" +
            "/ColorSpace/DeviceRGB/BitsPerComponent 8$filter"

    companion object {
        /** A PNG without transparency, whose compressed pixels a PDF reads as they are; `null` for others. */
        fun png(png: ByteArray): PageImage? {
            val input = DataInputStream(png.inputStream())
            input.skipBytes(16)
            val width = input.readInt()
            val height = input.readInt()
            val rgb = input.readByte().toInt() == 8 && input.readByte().toInt() == 2
            input.skipBytes(7)
            if (!rgb) return null
            val pixels = ByteArrayOutputStream(png.size)
            while (true) {
                val chunk = ByteArray(input.readInt())
                val type = ByteArray(4).also(input::readFully).decodeToString()
                input.readFully(chunk)
                input.skipBytes(4)
                if (type == "IDAT") pixels.write(chunk)
                if (type == "IEND") break
            }
            val filter = "/Filter/FlateDecode" +
                "/DecodeParms<</Predictor 15/Colors 3/BitsPerComponent 8/Columns $width>>"
            return PageImage(width, height, filter, pixels.toByteArray())
        }

        fun jpeg(jpeg: ByteArray, width: Int, height: Int) =
            PageImage(width, height, "/Filter/DCTDecode", jpeg)
    }
}

/**
 * Writes a PDF of pictures, with their text invisible on top, so that it can be selected and
 * searched. Each page goes to [output] at once: `android.graphics.pdf.PdfDocument` keeps the
 * pixels of every page in memory until the end.
 */
internal class PdfWriter(private val output: OutputStream, private val paper: Paper) : Closeable {
    private val offsets = mutableMapOf<Int, Long>()
    private var written = 0L
    private var last = FONTS
    private val pages = mutableListOf<Int>()

    /** Every character used, with its place in the fonts of [FONT_SIZE] characters. */
    private val characters = linkedMapOf<Int, Int>()

    init {
        // The second line holds bytes above 127, so programs treat the file as binary.
        write("%PDF-1.4\n%".encodeToByteArray() + byteArrayOf(-30, -29, -49, -45) + '\n'.code.toByte())
    }

    /** Adds a page that shows [image] [height] points high inside the margins. */
    fun add(image: PageImage, height: Double, words: List<Word>) {
        val picture = stream(++last, image.header, image.data)
        val y = paper.height - paper.margin - height
        val content = buildString {
            append("q ${n(paper.contentWidth)} 0 0 ${n(height)} ${n(paper.margin)} ${n(y)} cm /P Do Q\n")
            // Mode 3 draws no letters: the picture already shows them.
            append("BT 3 Tr\n")
            for (word in words) show(word)
            append("ET\n")
        }
        val drawing = compressed(++last, content)
        val page = ++last
        pages += page
        obj(
            page,
            "<</Type/Page/Parent $PAGES 0 R/MediaBox[0 0 ${n(paper.width)} ${n(paper.height)}]" +
                "/Resources<</XObject<</P $picture 0 R>>/Font $FONTS 0 R>>/Contents $drawing 0 R>>"
        )
    }

    /** Shows the word with characters of equal width, stretched to be as wide as the word. */
    private fun StringBuilder.show(word: Word) {
        val points = word.text.codePoints().toArray()
        val codes = points.map { characters.getOrPut(it) { characters.size } }
        val visible = word.text.trimEnd().codePoints().count()
        if (visible == 0L || word.width <= 0 || word.height <= 0) return
        val stretch = 100 * word.width / (visible * word.height)
        val x = paper.margin + word.x
        val baseline = paper.height - paper.margin - word.y - word.height * ASCENT
        append("${n(stretch)} Tz 1 0 0 1 ${n(x)} ${n(baseline)} Tm")
        var font = -1
        for (code in codes) {
            if (code / FONT_SIZE != font) {
                if (font >= 0) append("> Tj")
                font = code / FONT_SIZE
                append(" /F$font ${n(word.height)} Tf <")
            }
            append(hex(code % FONT_SIZE, 2))
        }
        append("> Tj\n")
    }

    /** Writes what the pages share, and where each object starts. */
    override fun close() {
        val descriptor = ++last
        obj(
            descriptor,
            "<</Type/FontDescriptor/FontName/Helvetica/Flags 32/FontBBox[0 -200 1000 800]" +
                "/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>"
        )
        val fonts = characters.keys.chunked(FONT_SIZE).map { font(it, descriptor) }
        obj(FONTS, fonts.indices.joinToString("", "<<", ">>") { "/F$it ${fonts[it]} 0 R" })
        obj(PAGES, "<</Type/Pages/Count ${pages.size}/Kids[${pages.joinToString(" ") { "$it 0 R" }}]>>")
        obj(CATALOG, "<</Type/Catalog/Pages $PAGES 0 R>>")
        val table = written
        val rows = (1..last).joinToString("") { "${offsets.getValue(it)}".padStart(10, '0') + " 00000 n \n" }
        write("xref\n0 ${last + 1}\n0000000000 65535 f \n$rows".encodeToByteArray())
        write(
            "trailer\n<</Size ${last + 1}/Root $CATALOG 0 R>>\nstartxref\n$table\n%%EOF\n".encodeToByteArray()
        )
        output.close()
    }

    /**
     * A font for text nobody sees. Every PDF reader has Helvetica, so it is not in the file. Its
     * letters all count as one em wide, and the map says which characters they stand for.
     */
    private fun font(points: List<Int>, descriptor: Int): Int {
        val rows = points.withIndex().chunked(100).joinToString("") { part ->
            part.joinToString("", "${part.size} beginbfchar\n", "endbfchar\n") { (code, point) ->
                val text = String(Character.toChars(point)).map { hex(it.code, 4) }.joinToString("")
                "<${hex(code, 2)}> <$text>\n"
            }
        }
        val map = compressed(
            ++last,
            "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
                "/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def\n" +
                "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
                "1 begincodespacerange\n<00> <FF>\nendcodespacerange\n$rows" +
                "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"
        )
        val font = ++last
        obj(
            font,
            "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding" +
                "/FirstChar 0/LastChar ${points.size - 1}/Widths[${points.joinToString(" ") { "1000" }}]" +
                "/FontDescriptor $descriptor 0 R/ToUnicode $map 0 R>>"
        )
        return font
    }

    private fun compressed(number: Int, text: String): Int {
        val data = ByteArrayOutputStream()
        DeflaterOutputStream(data).use { it.write(text.encodeToByteArray()) }
        return stream(number, "/Filter/FlateDecode", data.toByteArray())
    }

    private fun stream(number: Int, header: String, data: ByteArray): Int {
        offsets[number] = written
        write("$number 0 obj\n<<$header/Length ${data.size}>>\nstream\n".encodeToByteArray())
        write(data)
        write("\nendstream\nendobj\n".encodeToByteArray())
        return number
    }

    private fun obj(number: Int, value: String) {
        offsets[number] = written
        write("$number 0 obj\n$value\nendobj\n".encodeToByteArray())
    }

    private fun write(bytes: ByteArray) {
        output.write(bytes)
        written += bytes.size
    }

    private companion object {
        const val CATALOG = 1
        const val PAGES = 2
        const val FONTS = 3

        /** How many characters one byte can name. */
        const val FONT_SIZE = 256

        /** How much of a line of text is above the line its letters stand on. */
        const val ASCENT = 0.8

        /** A PDF number has no exponent. */
        fun n(value: Double): String = String.format(Locale.ROOT, "%.3f", value)

        fun hex(value: Int, digits: Int): String = String.format(Locale.ROOT, "%0${digits}X", value)
    }
}
