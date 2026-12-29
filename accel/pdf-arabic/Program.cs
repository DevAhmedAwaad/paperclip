using UglyToad.PdfPig;
using System.Text.Json;
using ArabicPdf;

if (args.Length == 0 || args[0] == "test")
{
    RunTests();
    return;
}
if (args[0] == "extract")
{
    using var stream = File.OpenRead(args[1]);
    Console.WriteLine(JsonSerializer.Serialize(Extractor.Extract(stream), JsonSerializerOptions.Web));
    return;
}
foreach (var name in args.Skip(1))
{
    if (args[0] == "corrected")
    {
        using var stream = File.OpenRead(name);
        Console.WriteLine(JsonSerializer.Serialize(Extractor.Extract(stream).Select(p=>p.Text)));
    }
    else
    {
        using var pdf = PdfDocument.Open(name);
        Console.WriteLine(JsonSerializer.Serialize(pdf.GetPages().Select(p=>p.Text)));
    }
}

static void RunTests()
{
    using var process = System.Diagnostics.Process.GetCurrentProcess();
    Console.WriteLine($"Idle RSS {process.WorkingSet64} bytes");
    var truth = JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText("fixtures/truth.json"))!;
    static void Require(bool ok, string why)
    {
        if (!ok) throw new Exception(why);
    }
    static string Compact(string s) => string.Concat(s.Where(c => !char.IsWhiteSpace(c)));
    static string[] Numbers(string s) => System.Text.RegularExpressions.Regex.Matches(s, @"\d+(?:[.٫]\d+)?")
        .Select(m => m.Value).Order().ToArray();

    Require(truth.Count == 21, "Fixture count");
    int numbers = 0;
    foreach (var (name, expected) in truth)
    {
        using var input = File.OpenRead(Path.Combine("fixtures", name));
        var page = Extractor.Extract(input).Single();
        Require(page.Number == 1 && page.Words.Length > 0, name);
        Require(page.Words.All(w => w.Width > 0 && w.Height > 0 && double.IsFinite(w.X+w.Y)), name);
        Require(Numbers(page.Text).SequenceEqual(Numbers(expected)), name);
        numbers += Numbers(expected).Length;
        if (name.Contains("columns"))
            Require(page.Warnings.Any(w=>w.StartsWith("ORDER")), name);
        else
            Require(Compact(page.Text) == Compact(expected), name);
        if (name.Contains("english"))
        {
            using var pdf = PdfDocument.Open(Path.Combine("fixtures", name));
            Require(Compact(pdf.GetPage(1).Text) == Compact(page.Text), name);
        }
    }
    Require(numbers == 42, "Unexpected number count");
    using var blank = File.OpenRead("fixtures/blank-pages.pdf");
    var pages = Extractor.Extract(blank);
    Require(pages.Select(p=>p.Number).SequenceEqual([1,2]), "Page numbering");
    Require(pages.All(p=>p.Warnings.Any(w=>w.StartsWith("EMPTY"))), "Empty page warning");
    process.Refresh();
    Console.WriteLine($"Passed {truth.Count} text PDFs and one blank PDF, {numbers} numbers. Peak RSS {process.PeakWorkingSet64} bytes.");
}
