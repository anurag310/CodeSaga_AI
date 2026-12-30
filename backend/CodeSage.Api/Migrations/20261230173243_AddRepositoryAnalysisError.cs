using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CodeSage.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddRepositoryAnalysisError : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AnalysisError",
                table: "Repositories",
                type: "text",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("ALTER TABLE \"Repositories\" DROP COLUMN IF EXISTS \"AnalysisError\";");
        }
    }
}
