using System.Text;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

namespace ArabicPdf;

public record ExtractedWord(string Text, double X, double Y, double Width, double Height);
public record ExtractedPage(int Number, string Text, ExtractedWord[] Words, string[] Warnings);

public static class Extractor
{
    public static ExtractedPage[] Extract(Stream input)
    {
        using var pdf = PdfDocument.Open(input);
        return pdf.GetPages().Select(ReadPage).ToArray();
    }

    private static bool IsArabic(char c) => char.IsLetter(c) &&
        (c is >= '\u0600' and <= '\u06ff' or >= '\u0750' and <= '\u077f'
            or >= '\u08a0' and <= '\u08ff' or >= '\ufb50' and <= '\ufdff'
            or >= '\ufe70' and <= '\ufeff');

    private static string Compact(string s) => string.Concat(s.Where(c => !char.IsWhiteSpace(c)));

    private static ExtractedPage ReadPage(Page page)
    {
        var warnings = new SortedSet<string>(StringComparer.Ordinal);
        var words = new List<ExtractedWord>();
        var lines = new List<string>();
        var rows = new List<List<Word>>();
        var baseline = double.NaN;
        var source = page.Text;
        if (source.Contains('\ufffd') || source.Contains('\0'))
            warnings.Add("ENCODING Some characters have no reliable mapping.");
        if (source.Any(char.IsDigit))
            warnings.Add("NUMBERS Verify digit grouping against the page.");
        if (page.Letters.Any(l => l.TextOrientation != TextOrientation.Horizontal))
            warnings.Add("ROTATION Rotated text requires manual review.");

        // Cluster nearby baselines even if different fonts shift them slightly.
        foreach (var word in page.GetWords().OrderByDescending(w => w.Letters[0].StartBaseLine.Y))
        {
            var y = word.Letters[0].StartBaseLine.Y;
            if (rows.Count == 0 || baseline - y > 1.5)
            {
                rows.Add([]);
                baseline = y;
            }
            rows[^1].Add(word);
        }
        foreach (var row in rows)
        {
            var rtl = row.Any(w => w.Text.Any(IsArabic));
            var ordered = row.OrderBy(w => rtl ? -w.BoundingBox.Left : w.BoundingBox.Left);
            var line = new List<string>();
            if (rtl && row.Count > 1)
                warnings.Add("ORDER Spatial rows only. Check columns and bidirectional runs.");
            foreach (var word in ordered)
            {
                var box = word.BoundingBox;
                var text = word.Text;
                if (text.Any(IsArabic))
                {
                    // Reverse placement, never the characters inside one ligature.
                    if (text.All(IsArabic) && word.Letters.All(l => l.TextOrientation == TextOrientation.Horizontal))
                    {
                        text = string.Concat(word.Letters.OrderByDescending(l => l.StartBaseLine.X)
                            .Select(l => l.Value.Normalize(NormalizationForm.FormKC)));
                    }
                    else warnings.Add("MIXED Preserved original mixed token. Check punctuation and marks.");
                }
                words.Add(new(text, box.Left, box.Bottom, box.Width, box.Height));
                line.Add(text);
            }
            lines.Add(string.Join(' ', line));
        }
        var result = string.Join('\n', lines);
        if (!source.Any(IsArabic) && Compact(result) != Compact(source))
        {
            result = source;
            warnings.Add("ORDER Preserved original stream order.");
        }
        if (string.IsNullOrWhiteSpace(result)) warnings.Add("EMPTY No extractable text.");
        return new(page.Number, result, words.ToArray(), warnings.ToArray());
    }
}
