using System.Windows;

namespace DeskrawlLab.App.Views;

/// <summary>一个只会问「叫什么名字」的小弹窗。构筑存档、方案重命名都用它，不要各写一份。</summary>
public partial class NameDialog : Window
{
    public string Value => NameBox.Text.Trim();

    public NameDialog()
    {
        InitializeComponent();
        Loaded += (_, _) => { NameBox.Focus(); NameBox.SelectAll(); };
    }

    private void Ok_Click(object sender, RoutedEventArgs e)
    {
        if (Value.Length == 0)
        {
            HintText.Text = "名字不能是空的。";
            return;
        }
        DialogResult = true;
    }

    /// <summary>返回 null = 用户取消；否则是去空白后的名字。</summary>
    public static string? Ask(Window? owner, string title, string initial = "", string hint = "")
    {
        var dlg = new NameDialog { Owner = owner };
        dlg.Title = title;
        dlg.TitleText.Text = title;
        dlg.NameBox.Text = initial;
        if (!string.IsNullOrWhiteSpace(hint)) dlg.HintText.Text = hint;
        return dlg.ShowDialog() == true ? dlg.Value : null;
    }
}
